import { Prisma } from "@prisma/client";
import { z } from "zod";
import { basePrisma } from "../../config/prisma.js";

export function setScope(tx, scope) {
  return tx.$queryRaw`SELECT set_config('snapdeal.workspace', ${scope.workspaceId}, true),
    set_config('snapdeal.account', ${scope.marketplaceAccountId}, true),
    set_config('snapdeal.environment', ${scope.environment}, true)`;
}

const id = z.string().trim().min(1);
const scopeInput = z
  .object({
    grantId: id.optional(),
    workspaceId: id,
    actualUserId: id,
    marketplaceAccountId: id,
    environment: z.enum(["sandbox", "production"]),
  })
  .strict();

// Never accept a value already rounded by floating point conversion.
export function amount(value) {
  if (
    typeof value !== "string" &&
    typeof value !== "bigint" &&
    !Number.isSafeInteger(value) &&
    !Prisma.Decimal.isDecimal(value)
  ) {
    throw new TypeError("Supply exact decimal text or a safe integer");
  }
  const text = String(value);
  if (!/^-?\d{1,19}(\.\d{1,2})?$/.test(text)) throw new RangeError("Invalid Decimal(21,2)");
  return new Prisma.Decimal(text);
}

const money = z.unknown().transform(amount);
const packageData = z
  .object({
    orderId: id,
    packageReferenceCode: id,
    sourceUpdatedAt: z.date(),
    manifestCode: id.nullish(),
    manifestByDate: z.date().nullish(),
    invoiceNumber: id.nullish(),
  })
  .strict();
const itemData = z
  .object({
    orderItemId: id,
    orderId: id,
    suborderCode: id,
    siReferenceCode: id.nullish(),
    orderCode: id.nullish(),
    siStatusCode: id,
    supc: id,
    price: money,
    mrp: money.nullish(),
    sourceUpdatedAt: z.date(),
  })
  .strict();
const mapping = z
  .object({
    supc: id,
    sellerSku: id,
    productId: id,
    productVariantId: id,
    warehouseId: id.nullish(),
  })
  .strict();
const configuration = z
  .object({
    fetchedAt: z.date(),
    fulfilmentModes: z.array(
      z
        .object({
          fulfilmentModelCode: id,
          invoiceOption: z.string().nullish(),
          specialPanelAccess: z.string().nullish(),
        })
        .strict(),
    ),
  })
  .strict();
const event = z.object({ topicArn: id, messageId: id, notificationType: id }).strict();
const submission = z
  .object({
    kind: z.enum(["INVENTORY", "PRICING"]),
    requestKey: id,
    uploadId: id,
  })
  .strict();
const log = z
  .object({
    operation: id,
    runKey: id,
    state: z.enum(["RUNNING", "SUCCEEDED", "PARTIAL", "FAILED"]),
    errorCode: z
      .enum(["DENIED", "REMOTE", "NETWORK", "INVALID_RESPONSE", "LIMIT", "DATABASE"])
      .nullable()
      .optional(),
    httpStatus: z.int().min(100).max(599).nullable().optional(),
    unlinked: z.int().nonnegative().optional(),
    processed: z.int().nonnegative(),
    failed: z.int().nonnegative(),
    finishedAt: z.date().nullable(),
  })
  .strict();
const feed = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("PRICING"),
      requestKey: id,
      lines: z
        .array(z.object({ supc: id, mrp: money, sellingPrice: money }).strict())
        .min(1)
        .max(1000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("INVENTORY"),
      requestKey: id,
      lines: z
        .array(z.object({ supc: id, availableInventory: z.int().nonnegative() }).strict())
        .min(1)
        .max(1000),
    })
    .strict(),
]);

// The first insert owns the external key. A replay may advance its snapshot,
// but cannot attach the same package or suborder to a different core row.
async function snapshot(model, key, data) {
  const inserted = await model.createMany({ data: [{ ...key, ...data }], skipDuplicates: true });
  if (inserted.count) return true;
  const current = await model.findFirst({ where: key, select: { sourceUpdatedAt: true } });
  if (!current) throw new Error("Snapdeal external identifier conflict");
  const changed = await model.updateMany({
    where: { ...key, sourceUpdatedAt: { lt: data.sourceUpdatedAt } },
    data,
  });
  return changed.count === 1;
}

// Internal persistence only. Take actor/workspace from authenticated context.
// The caller must do network I/O outside the transaction.
export async function withSellerTransaction(context, work, db = basePrisma) {
  const { workspaceId, actualUserId, marketplaceAccountId, environment, grantId } = scopeInput.parse(context);
  const scope = { workspaceId, marketplaceAccountId, environment: environment.toUpperCase() };
  return db.$transaction(async (tx) => {
    const grant = await tx.snapdealConnection.findFirst({
      where: {
        id: grantId,
        workspaceId,
        userId: actualUserId,
        marketplaceAccountId,
        environment,
        status: "verified",
        marketplaceAccount: {
          userId: workspaceId,
          isActive: true,
          connectionStatus: "CONNECTED",
          marketplace: { marketplaceCode: "SNAPDEAL", isActive: true },
        },
      },
      select: { identity: true, marketplaceAccount: { select: { marketplaceId: true } } },
    });
    if (!grant) throw new Error("No verified Snapdeal grant for this account");
    await setScope(tx, scope);
    const seller = {
      ...scope,
      marketplaceId: grant.marketplaceAccount.marketplaceId,
      sellerIdentity: grant.identity,
    };
    await tx.snapdealSellerConfiguration.createMany({ data: [seller], skipDuplicates: true });
    if (
      !(await tx.snapdealSellerConfiguration.findFirst({
        where: seller,
        select: { marketplaceAccountId: true },
      }))
    ) {
      throw new Error("Seller identity conflicts with existing Snapdeal data");
    }

    return work(tx, scope);
  }, { timeout: 30000 });
}

export function withSnapdealData(context, work, db = basePrisma) {
  return withSellerTransaction(context, (tx,scope) => {
    return work({
      listingCodes() {
        return tx.snapdealProductMapping.findMany({
          where: scope,
          select: { supc: true },
          orderBy: { supc: "asc" },
        });
      },
      async observeListing(supc, values, checkedAt) {
        const parsed = z
          .union([
            z.object({ remoteInventory: z.int() }).strict(),
            z.object({ remoteMrp: money, remoteSellingPrice: money }).strict(),
          ])
          .parse(values);
        const stamp = "remoteMrp" in parsed ? "pricingCheckedAt" : "inventoryCheckedAt";
        return tx.snapdealProductMapping.updateMany({
          where: { ...scope, supc: id.parse(supc), OR: [{ [stamp]: null }, { [stamp]: { lt: checkedAt } }] },
          data: { ...parsed, [stamp]: checkedAt },
        });
      },
      saveConfiguration(input) {
        const data = configuration.parse(input);
        return tx.snapdealSellerConfiguration.updateMany({
          where: { ...scope, OR: [{ fetchedAt: null }, { fetchedAt: { lt: data.fetchedAt } }] },
          data,
        });
      },
      savePackage(input) {
        const { orderId, packageReferenceCode, ...data } = packageData.parse(input);
        return snapshot(tx.snapdealOrderData, { ...scope, orderId, packageReferenceCode }, data);
      },
      saveItem(input) {
        const { orderItemId, orderId, suborderCode, ...data } = itemData.parse(input);
        return snapshot(tx.snapdealOrderItemData, { ...scope, orderId, orderItemId, suborderCode }, data);
      },
      mapProduct(input) {
        const { supc, ...data } = mapping.parse(input);
        const key = { ...scope, supc };
        return tx.snapdealProductMapping.upsert({
          where: { workspaceId_marketplaceAccountId_environment_supc: key },
          create: { ...key, ...data },
          update: data,
        });
      },
      async enqueue(input) {
        const { lines, ...header } = feed.parse(input);
        if (new Set(lines.map((line) => line.supc)).size !== lines.length) throw new Error("Repeated SUPC");
        const key = { ...scope, ...header };
        const result = await tx.snapdealFeedJob.createMany({ data: [key], skipDuplicates: true });
        if (!result.count) {
          const saved = await tx.snapdealFeedLine.findMany({ where: key });
          const bySupc = new Map(saved.map((line) => [line.supc, line]));
          if (
            saved.length !== lines.length ||
            lines.some((line) => {
              const old = bySupc.get(line.supc);
              return !old || Object.entries(line).some(([k, v]) => String(old[k]) !== String(v));
            })
          )
            throw new Error("Request key reused with a different feed");
          return false;
        }
        await tx.snapdealFeedLine.createMany({ data: lines.map((line) => ({ ...key, ...line })) });
        return true;
      },
      async recordSubmission(input) {
        const { uploadId, ...header } = submission.parse(input);
        const key = { ...scope, ...header };
        const result = await tx.snapdealFeedJob.updateMany({
          where: { ...key, state: { in: ["QUEUED", "RUNNING"] }, uploadId: null },
          data: { uploadId, state: "SUBMITTED" },
        });
        if (result.count) return true;
        if (!(await tx.snapdealFeedJob.findFirst({ where: { ...key, uploadId } }))) {
          throw new Error("Unknown job or conflicting Snapdeal upload ID");
        }
        return false;
      },
      async recordRun(input) {
        const { operation, runKey, ...data } = log.parse(input);
        const key = { ...scope, operation, runKey, grantId:context.grantId };
        if (data.finishedAt === null) {
          await tx.snapdealSyncLog.createMany({
            data: [{ ...key, ...data, startedAt: new Date() }],
            skipDuplicates: true,
          });
        }
        return tx.snapdealSyncLog.updateMany({ where: { ...key, finishedAt: null }, data });
      },
      // Call only after verification of SNS signature, topic and seller association.
      recordNotification(input) {
        return tx.snapdealWebhookEvent.createMany({
          data: [{ ...scope, ...event.parse(input) }],
          skipDuplicates: true,
        });
      },
    });
  },db);
}
