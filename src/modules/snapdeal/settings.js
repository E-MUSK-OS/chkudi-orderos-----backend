import { syncOrders } from "./orderSync.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { config, decrypt, environments } from "./client.js";
import { setScope, withSnapdealData } from "./data.js";

export const operations = ["orders", "inventory", "pricing"];

async function history(db, grant) {
  const scope = {
    workspaceId: grant.workspaceId,
    marketplaceAccountId: grant.marketplaceAccountId,
    environment: grant.environment.toUpperCase(),
  };
  return db.$transaction(async (tx) => {
    await setScope(tx, scope);
    const seller = await tx.snapdealSellerConfiguration.findFirst({
      where: scope,
      select: { sellerIdentity: true },
    });
    if (seller && seller.sellerIdentity !== grant.identity) return { blocked: true };
    const where = { ...scope, operation: { in: operations } };
    const logs = await tx.snapdealSyncLog.findMany({
      where,
      take: 30,
      orderBy: { startedAt: "desc" },
      select: {
        operation: true,
        state: true,
        startedAt: true,
        finishedAt: true,
        processed: true,
        failed: true,
        unlinked: true,
        orderProgress:true,
        errorCode: true,
        httpStatus: true,
      },
    });
    const success = await tx.snapdealSyncLog.findFirst({
      where: { ...where, state: "SUCCEEDED", finishedAt: { not: null } },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    });
    const lastError = await tx.snapdealSyncLog.findFirst({
      where: { ...where, errorCode: { not: null } },
      orderBy: { startedAt: "desc" },
      select: { operation: true, startedAt: true, errorCode: true, httpStatus: true },
    });
    const confirmed = await tx.snapdealSyncLog.findMany({
      where: { ...where, grantId: grant.id, OR: [{ state: "SUCCEEDED" }, { errorCode: "DENIED" }] },
      orderBy: { startedAt: "desc" },
      distinct: ["operation"],
      select: { operation: true, state: true },
    });
    const mapped = await tx.snapdealProductMapping.count({ where: scope });
    return {
      logs,
      lastSuccess: success?.finishedAt ?? null,
      lastError,
      mapped,
      confirmed: confirmed.filter((row) => row.state === "SUCCEEDED").map((row) => row.operation),
    };
  });
}

export async function settings(db, workspaceId, actualUserId) {
  const marketplace = await db.marketplace.findUnique({
    where: { marketplaceCode: "SNAPDEAL" },
    select: { id: true, isActive: true },
  });
  const enabled = environments.filter((env) => config(env));
  if (!marketplace?.isActive) return { marketplaceId: null, enabled, accounts: [] };
  const rows = await db.marketplaceAccount.findMany({
    where: {
      userId: workspaceId,
      marketplaceId: marketplace.id,
      OR: [{ snapdealConnection: null }, { snapdealConnection: { userId: actualUserId, workspaceId } }],
    },
    select: {
      id: true,
      sellerName: true,
      sellerCode: true,
      displayName: true,
      isActive: true,
      connectionStatus: true,
      snapdealConnection: {
        select: {
          id: true,
          workspaceId: true,
          marketplaceAccountId: true,
          identity: true,
          environment: true,
          company: true,
          status: true,
          checkedAt: true,
          verifiedAt: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const accounts = [];
  for (const { snapdealConnection: grant, ...row } of rows) {
    if (!grant) {
      accounts.push({ ...row, connection: null, activity: null });
      continue;
    }
    const { environment, company, status, checkedAt, verifiedAt } = grant;
    const activity = await history(db, grant).catch(() => null);
    accounts.push({ ...row, connection: { environment, company, status, checkedAt, verifiedAt }, activity });
  }
  return { marketplaceId: marketplace.id, enabled, accounts };
}

class SyncFailure extends Error {
  constructor(code, status = null) {
    super(code);
    this.status = status;
  }
}

const price = z.object({ supc: z.string(), sellingPrice: z.int(), mrp: z.int() });
const stock = z.object({ supc: z.string(), availableInventory: z.int() });

function reader(cfg, token, request) {
  const signal = AbortSignal.timeout(25000);
  return async (path, query, schema) => {
    const url = new URL("/seller-api" + path, cfg.gateway);
    url.search = new URLSearchParams(query).toString();
    let response;
    try {
      response = await request(url, {
        method: "GET",
        redirect: "error",
        signal,
        headers: { clientId: cfg.clientId, "X-Auth-Token": cfg.partnerToken, "X-Seller-AuthZ-Token": token },
      });
    } catch {
      throw new SyncFailure("NETWORK");
    }
    if (response.status !== 200) {
      throw new SyncFailure([401, 403].includes(response.status) ? "DENIED" : "REMOTE", response.status);
    }
    const body = await response.json().catch(() => null);
    const parsed = schema.safeParse(body?.payload);
    if (!parsed.success) throw new SyncFailure("INVALID_RESPONSE", 200);
    return parsed.data;
  };
}

export async function syncSeller(db, actor, marketplaceAccountId, operation, request = fetch) {
  if (operation==="orders") return syncOrders(db,actor,marketplaceAccountId,{},request);
  if (!operations.includes(operation)) return { status: 400 };
  const grant = await db.snapdealConnection.findFirst({
    where: {
      workspaceId: actor.workspaceId,
      userId: actor.actualUserId,
      marketplaceAccountId,
      status: "verified",
      marketplaceAccount: {
        isActive: true,
        userId: actor.workspaceId,
        connectionStatus: "CONNECTED",
        marketplace: { marketplaceCode: "SNAPDEAL", isActive: true },
      },
    },
  });
  if (!grant) return { status: 403 };
  const cfg = config(grant.environment);
  if (!cfg) return { status: 503 };
  const context = { ...actor, marketplaceAccountId, environment: grant.environment, grantId: grant.id };
  const run = (work) => withSnapdealData(context, work, db);
  const codes = await run((data) => data.listingCodes());
  if (!codes.length) return { status: 409, code: "NO_MAPPING" };
  const get = reader(cfg, decrypt(cfg, grant), request);
  const log = { operation, runKey: randomUUID(), processed: 0, failed: 0, unlinked: 0 };
  await run((data) => data.recordRun({ ...log, state: "RUNNING", finishedAt: null }));
  try {
    {
      const pricing = operation === "pricing";
      for (let i = 0; i < codes.length; i += 10) {
        const batch = codes.slice(i, i + 10).map((row) => row.supc);
        const checkedAt = new Date();
        const rows = await get(
          pricing ? "/products/price/bulk" : "/products/inventory/bulk",
          { supcs: batch.join(",") },
          z.array(pricing ? price : stock),
        );
        if (
          rows.length !== batch.length ||
          new Set(rows.map((r) => r.supc)).size !== batch.length ||
          rows.some((row) => !batch.includes(row.supc))
        )
          throw new SyncFailure("INVALID_RESPONSE");
        await run(async (data) => {
          for (const row of rows) {
            await data.observeListing(
              row.supc,
              pricing
                ? { remoteMrp: row.mrp, remoteSellingPrice: row.sellingPrice }
                : { remoteInventory: row.availableInventory },
              checkedAt,
            );
          }
        });
        log.processed += rows.length;
      }
    }
    await run((data) => data.recordRun({ ...log, state: "SUCCEEDED", finishedAt: new Date() }));
    return { status: 200, processed: log.processed, unlinked: log.unlinked };
  } catch (err) {
    const failure = err instanceof SyncFailure ? err : new SyncFailure("DATABASE");
    await run((data) =>
      data.recordRun({
        ...log,
        failed: 1,
        state: log.processed ? "PARTIAL" : "FAILED",
        finishedAt: new Date(),
        errorCode: failure.message,
        httpStatus: failure.status,
      }),
    );
    return { status: 502, code: failure.message };
  }
}
