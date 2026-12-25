import prisma from "../../../config/prisma.js";
import { attachStatuses } from "./vendorStatus.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { exchangeRefreshToken } from "../client/spApiClient.js";
import { fetchOrderCatalogTitles } from "./vendorCatalog.js";
import {
  catalogIndex,
  fetchOrders,
  importState,
  indiaDate,
  key,
  normalizePo,
  requirePo,
} from "./vendorPo.js";

const logType = "VENDOR_PO";
export async function storeFor(db, userId, storeId) {
  requirePo(typeof storeId === "string" && storeId.length, "Choose a store.");
  const store = await db.webstore.findFirst({
    where: { userId, id: storeId, isActive: true },
    select: { id: true, storeName: true, marketplaceName: true },
  });
  requirePo(store, "Select an active webstore.");
  return store;
}

export const accountFilter = (userId) => ({
  userId,
  isActive: true,
  connectionStatus: "CONNECTED",
  user: { isVerified: true },
  marketplace: { marketplaceCode: "AMAZON_VENDOR", isActive: true },
  connection: {
    userId,
    status: "CONNECTED",
    environment: "PRODUCTION",
    encryptedRefreshToken: { not: null },
  },
});

export async function connected(userId, accountId) {
  requirePo(typeof accountId === "string" && accountId, "Choose a Vendor account.");
  const account = await prisma.marketplaceAccount.findFirst({
    where: { ...accountFilter(userId), id: accountId },
    include: { connection: true },
  });
  requirePo(account, "Reconnect this Vendor account in Amazon settings.");
  return account;
}

export async function settings(userId, storeId) {
  await storeFor(prisma, userId, storeId);
  const [vendors, link, history] = await Promise.all([
    prisma.marketplaceAccount.findMany({
      where: accountFilter(userId),
      select: { id: true, sellerCode: true },
    }),
    prisma.vendorPoLink.findFirst({ where: { userId, storeId } }),
    prisma.amazonSyncLog.findMany({
      where: { userId, syncType: logType, details: { path: ["storeId"], equals: storeId } },
      orderBy: { startedAt: "desc" },
      take: 5,
      select: {
        startedAt: true,
        status: true,
        triggeredBy: true,
        itemsCreated: true,
        itemsUpdated: true,
        itemsProcessed: true,
        errorMessage: true,
      },
    }),
  ]);
  return { vendors, link, history, scheduler: process.env.AMAZON_SYNC_ENABLED !== "false" };
}

export async function saveLink(userId, { storeId, accountId, vendorCode, autoSync, unlink }) {
  await storeFor(prisma, userId, storeId);
  if (unlink === true) return prisma.vendorPoLink.deleteMany({ where: { userId, storeId } });
  await connected(userId, accountId);
  requirePo(
    typeof vendorCode === "string" && /^[A-Z0-9_.-]{1,64}$/.test(key(vendorCode)),
    "Enter the ordering vendor code shown in preview.",
  );
  const data = { accountId, vendorCode: key(vendorCode), autoSync: autoSync === true };
  return prisma.vendorPoLink.upsert({
    where: { storeId },
    create: { storeId, userId, ...data },
    update: data,
  });
}

export async function catalog(userId, orders) {
  const ids = [
    ...new Set(
      orders
        .flatMap((o) =>
          (o.orderDetails?.items ?? []).flatMap((i) => [
            i.vendorProductIdentifier,
            i.amazonProductIdentifier,
          ]),
        )
        .filter(Boolean),
    ),
  ];
  const match = (fields) => fields.map((f) => ({ [f]: { in: ids, mode: "insensitive" } }));
  const mappings = await prisma.skuMapping.findMany({
    where: { userId, OR: match(["shortSku", "barcodeSku", "fullSku", "asinBarcode", "ordercookSku"]) },
  });
  for (const row of mappings)
    ids.push(...[row.shortSku, row.fullSku, row.ordercookSku, row.barcodeSku].filter(Boolean));
  const variant = { isActive: true, OR: match(["variantSku", "asin"]) };
  const products = await prisma.product.findMany({
    where: {
      userId,
      isActive: true,
      OR: [...match(["sku", "masterSku", "asin"]), { variants: { some: variant } }],
    },
    select: {
      productName: true,
      masterSku: true,
      sku: true,
      asin: true,
      hsnCode: true,
      gstRate: true,
      variants: { where: variant, select: { variantSku: true, asin: true } },
    },
  });
  return catalogIndex(products, mappings);
}

function problem(err) {
  if (err.poError) return err.message;
  if (err.code === "P2002") return "Duplicate mapping or PO. Refresh and check existing records.";
  if (err.code === "P2034") return "PO changed during import. Preview again.";
  if (err.response?.status === 403) return "Amazon denied access to Purchase Orders.";
  if (err.response?.status === 404) return "PO not found for this account.";
  if (err.response?.status === 429) return "Amazon rate limit reached. Retry shortly.";
  if (err.code === "P2021" || err.code === "P2022") return "The Vendor PO database migration is required.";
  return "Could not sync Amazon POs. Check the connection and retry.";
}

export async function processOrders(
  db,
  userId,
  input,
  orders,
  index,
  auto,
  refresh = false,
  amazonTitles = new Map(),
) {
  const { storeId, accountId, selection } = input;
  const store = await storeFor(db, userId, storeId);
  const links = await db.vendorPoLink.findMany({ where: { userId, OR: [{ storeId }, { accountId }] } });
  const link = links.find((l) => l.storeId === storeId);
  if (auto)
    requirePo(
      link?.autoSync && link.accountId === accountId && link.vendorCode === input.vendorCode,
      "Link changed.",
    );
  const numbers = orders.map((o) => key(o.purchaseOrderNumber)).filter(Boolean);
  const existing = await db.requestedPO.findMany({
    where: {
      userId,
      OR: [{ storeId }, { vendorAccountId: accountId }],
      poNumber: { in: numbers, mode: "insensitive" },
    },
  });
  const byNumber = new Map(existing.map((row) => [key(row.poNumber), row]));
  const rows = [];
  let created = 0,
    updated = 0;
  for (const order of orders) {
    const poNumber = key(order.purchaseOrderNumber);
    const vendorCode = key(order.orderDetails?.sellingParty?.partyId);
    const previous = byNumber.get(poNumber);
    const owner = links.find((l) => l.accountId === accountId && l.vendorCode === vendorCode);
    const blocked =
      (owner && owner.storeId !== storeId) ||
      (link && (link.vendorCode !== vendorCode || link.accountId !== accountId));
    const row = { poNumber, vendorCode, amazonState: order.purchaseOrderState, state: "Other store" };
    rows.push(row);
    if (blocked) continue;
    const selected = selection?.find((s) => s.poNumber === poNumber);
    let data;
    try {
      data = normalizePo(order, index, amazonTitles);
    } catch (error) {
      if (!error.poError) throw error;
      row.state = error.message;
      continue;
    }
    const state = importState(previous, data, storeId, accountId);
    Object.assign(row, {
      state,
      amazonState: data.amazonState,
      revision: data.amazonRevision,
      previousRevision: previous?.amazonRevision,
      poDate: data.poDate,
      count: data.itemsCount,
      quantity: data.totalQuantity,
      amount: data.totalAmount,
      unmapped: data.items.filter((i) => i.rawData.Mapping === "Unmapped SKU").length,
      oldQuantity: previous?.storeId === storeId ? previous.totalQuantity : undefined,
    });
    if (!auto) {
      row.lines = data.items.map((i) => ({
        line: i.lineNo,
        sku: i.sku,
        asin: i.asin,
        quantity: i.quantity,
        accepted: i.acceptedQuantity,
        rejected: i.rejectedQuantity,
        unitPrice: i.unitPrice,
        mapping: i.rawData.Mapping,
      }));
    }
    if (
      selected &&
      (selected.revision !== data.amazonRevision ||
        selected.state !== state ||
        selected.previousRevision !== previous?.amazonRevision)
    ) {
      row.state = "Preview again";
      continue;
    }
    if ((auto || refresh || selected) && ["Changed", "Locked"].includes(state)) {
      const sameLines =
        previous.items.length === data.items.length &&
        previous.items.every((old, idx) => {
          const item = data.items[idx];
          return (
            old.lineNo === item.lineNo &&
            old.sku === item.sku &&
            old.asin === item.asin &&
            old.quantity === item.quantity &&
            old.unitPrice === item.unitPrice
          );
        });
      if (state === "Locked" || ((auto || refresh) && !sameLines)) {
        const canMerge =
          sameLines &&
          previous.items.every((old, idx) => (old.scannedQuantity || 0) <= data.items[idx].packableQuantity);
        const items = previous.items.map((old, idx) => {
          const fresh = data.items[idx];
          const acceptedQuantity = sameLines ? fresh.acceptedQuantity : null;
          const rejectedQuantity = sameLines ? fresh.rejectedQuantity : null;
          return {
            ...old,
            acceptedQuantity,
            rejectedQuantity,
            packableQuantity: canMerge ? fresh.packableQuantity : 0,
            rawData: {
              ...old.rawData,
              ...(fresh.rawData["Amazon product name"]
                ? { "Amazon product name": fresh.rawData["Amazon product name"] }
                : {}),
              "Accepted quantity": acceptedQuantity ?? "—",
              "Rejected quantity": rejectedQuantity ?? "—",
            },
          };
        });
        const amazonState =
          canMerge || ["Closed", "Cancelled"].includes(data.amazonState)
            ? data.amazonState
            : "Review required";
        await db.requestedPO.update({
          where: { id: previous.id },
          data: {
            items,
            amazonState,
            amazonRevision: canMerge ? data.amazonRevision : "review-" + data.amazonRevision,
          },
        });
        updated++;
        continue;
      }
    }
    if (refresh && state !== "Changed") continue;
    if (!refresh && (auto ? !["New", "Changed"].includes(state) : !selected)) continue;
    if (state === "New") {
      await db.requestedPO.create({
        data: {
          ...data,
          userId,
          storeId,
          storeName: store.storeName,
          marketplaceName: store.marketplaceName,
          vendorAccountId: accountId,
          fileName: "Amazon API",
          status: "Uploaded",
        },
      });
      created++;
    } else if (state === "Changed") {
      await db.requestedPO.update({ where: { id: previous.id }, data });
      updated++;
    } else continue;
    row.state = "Imported";
    delete row.lines;
  }
  return { rows, created, updated };
}

export async function runSync(userId, input, auto = false) {
  const { storeId, accountId, selection, from, to, number } = input;
  await storeFor(prisma, userId, storeId);
  const account = await connected(userId, accountId);
  requirePo(
    !selection ||
      (Array.isArray(selection) &&
        selection.length > 0 &&
        selection.length <= 1000 &&
        selection.every((s) => typeof s?.poNumber === "string")),
    "Select POs to import.",
  );
  const log = {
    userId,
    marketplaceAccountId: accountId,
    syncType: logType,
    details: { storeId },
    triggeredBy: auto ? "AUTOMATIC" : "MANUAL",
    startedAt: new Date(),
  };
  try {
    const config = publicConfig("VENDOR");
    const { accessToken } = await exchangeRefreshToken(
      readPublicToken(config, account, account.connection),
      config,
    );
    const link = await prisma.vendorPoLink.findFirst({ where: { userId, storeId } });
    requirePo(!link || link.accountId === accountId, "The linked account changed. Reopen this store.");
    const range = { from, to, number, vendorCode: link?.vendorCode };
    const orders = await fetchOrders(accessToken, range);
    await attachStatuses(accessToken, orders, range);
    if (auto) {
      const seen = new Set(orders.map((o) => o.purchaseOrderNumber));
      const changes = await fetchOrders(accessToken, { ...range, changed: true });
      for (const po of changes) {
        if (seen.has(po.purchaseOrderNumber)) continue;
        await attachStatuses(accessToken, [po], { number: po.purchaseOrderNumber });
        orders.push(po);
      }
    }
    const [index, amazonTitles] = await Promise.all([
      catalog(userId, orders),
      fetchOrderCatalogTitles({ accessToken, userId, accountId, orders }),
    ]);
    if (!selection && !auto)
      return processOrders(prisma, userId, input, orders, index, false, false, amazonTitles);
    return await prisma.$transaction(
      async (db) => {
        const result = await processOrders(
          db,
          userId,
          input,
          orders,
          index,
          auto,
          false,
          amazonTitles,
        );
        await db.amazonSyncLog.create({
          data: {
            ...log,
            status: "SUCCESS",
            completedAt: new Date(),
            itemsProcessed: orders.length,
            itemsCreated: result.created,
            itemsUpdated: result.updated,
          },
        });
        return result;
      },
      { isolationLevel: "Serializable", timeout: 30000 },
    );
  } catch (err) {
    if (selection || auto)
      await prisma.amazonSyncLog.create({
        data: { ...log, status: "FAILED", completedAt: new Date(), errorMessage: problem(err) },
      });
    throw err;
  }
}

export function poHandler(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req.user.id, req.body ?? {}));
    } catch (err) {
      res.status(err.response?.status === 403 ? 403 : 422).json({ message: problem(err) });
    }
  };
}

export async function syncLinkedStores() {
  const links = await prisma.vendorPoLink.findMany({ where: { autoSync: true } });
  for (const link of links) {
    const now = Date.now();
    try {
      await runSync(link.userId, { ...link, from: indiaDate(now - 6 * 86400000), to: indiaDate(now) }, true);
    } catch {
      console.warn("Amazon Vendor PO sync failed for a linked store.");
    }
  }
}
