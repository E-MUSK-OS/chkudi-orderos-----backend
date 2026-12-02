import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureMarketplacePolicyTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MarketplacePolicy" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "code" TEXT NOT NULL DEFAULT '1',
      "marketplaceName" TEXT NOT NULL,
      "zonalShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "localShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "nationalShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxOnShipping" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pgCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxOnPg" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "fullfillmentCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxOnFullfillment" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "otherCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxOnOther" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paymentDueDuration" INTEGER NOT NULL DEFAULT 7,
      "returnPendingDues" INTEGER NOT NULL DEFAULT 60,
      "paymentSchedule" INTEGER NOT NULL DEFAULT 15,
      "claimReturnDeliveredDays" DOUBLE PRECISION NOT NULL DEFAULT 40,
      "claimRtoDispatchedDays" INTEGER NOT NULL DEFAULT 0,
      "claimBuyerReturnApproveDays" INTEGER NOT NULL DEFAULT 0,
      "commissionStructures" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MarketplacePolicy_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplacePolicy_userId_idx" ON "MarketplacePolicy" ("userId")
  `);
  tableEnsured = true;
}

export const getMarketplacePoliciesRepo = async (userId) => {
  await ensureMarketplacePolicyTable();

  const [policies, dbMarketplaces] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "MarketplacePolicy" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    prisma.marketplace.findMany({
      where: { isActive: true },
      select: { marketplaceName: true },
      orderBy: { marketplaceName: "asc" },
    }),
  ]);

  const marketplaces = dbMarketplaces
    .map((m) => m.marketplaceName?.trim())
    .filter(Boolean);

  return {
    policies: Array.isArray(policies) ? policies : [],
    marketplaces,
  };
};

function sanitizePolicyPayload(payload = {}) {
  const num = (v, def = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  };
  const intNum = (v, def = 0) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : def;
  };
  const comm = Array.isArray(payload.commissionStructures)
    ? payload.commissionStructures.map((c) => ({
        categoryName: String(c?.categoryName || "").trim(),
        commissionPct: num(c?.commissionPct, 0),
        taxOnCommissionPct: num(c?.taxOnCommissionPct, 0),
        appliedFrom: String(c?.appliedFrom || "").trim(),
      }))
    : [];

  return {
    code: String(payload.code || "").trim(),
    marketplaceName: String(payload.marketplaceName || "").trim(),
    zonalShippingCharge: num(payload.zonalShippingCharge, 0),
    localShippingCharge: num(payload.localShippingCharge, 0),
    nationalShippingCharge: num(payload.nationalShippingCharge, 0),
    taxOnShipping: num(payload.taxOnShipping, 0),
    pgCharge: num(payload.pgCharge, 0),
    taxOnPg: num(payload.taxOnPg, 0),
    fullfillmentCharge: num(payload.fullfillmentCharge, 0),
    taxOnFullfillment: num(payload.taxOnFullfillment, 0),
    otherCharge: num(payload.otherCharge, 0),
    taxOnOther: num(payload.taxOnOther, 0),
    paymentDueDuration: intNum(payload.paymentDueDuration, 7),
    returnPendingDues: intNum(payload.returnPendingDues, 60),
    paymentSchedule: intNum(payload.paymentSchedule, 15),
    claimReturnDeliveredDays: num(payload.claimReturnDeliveredDays, 40),
    claimRtoDispatchedDays: intNum(payload.claimRtoDispatchedDays, 0),
    claimBuyerReturnApproveDays: intNum(payload.claimBuyerReturnApproveDays, 0),
    commissionStructures: JSON.stringify(comm),
  };
}

export const createMarketplacePolicyRepo = async (userId, payload) => {
  await ensureMarketplacePolicyTable();
  const d = sanitizePolicyPayload(payload);
  if (!d.marketplaceName) {
    const err = new Error("Marketplace Name is required.");
    err.statusCode = 400;
    throw err;
  }

  let code = d.code;
  if (!code) {
    const countRows = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS cnt FROM "MarketplacePolicy" WHERE "userId" = $1`,
      userId
    );
    const nextNum = (countRows?.[0]?.cnt || 0) + 1;
    code = String(nextNum);
  }

  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "MarketplacePolicy" (
      "id", "userId", "code", "marketplaceName",
      "zonalShippingCharge", "localShippingCharge", "nationalShippingCharge", "taxOnShipping",
      "pgCharge", "taxOnPg", "fullfillmentCharge", "taxOnFullfillment",
      "otherCharge", "taxOnOther", "paymentDueDuration", "returnPendingDues",
      "paymentSchedule", "claimReturnDeliveredDays", "claimRtoDispatchedDays",
      "claimBuyerReturnApproveDays", "commissionStructures", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, $8,
      $9, $10, $11, $12,
      $13, $14, $15, $16,
      $17, $18, $19,
      $20, $21::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    code,
    d.marketplaceName,
    d.zonalShippingCharge,
    d.localShippingCharge,
    d.nationalShippingCharge,
    d.taxOnShipping,
    d.pgCharge,
    d.taxOnPg,
    d.fullfillmentCharge,
    d.taxOnFullfillment,
    d.otherCharge,
    d.taxOnOther,
    d.paymentDueDuration,
    d.returnPendingDues,
    d.paymentSchedule,
    d.claimReturnDeliveredDays,
    d.claimRtoDispatchedDays,
    d.claimBuyerReturnApproveDays,
    d.commissionStructures
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT * FROM "MarketplacePolicy" WHERE "id" = $1`,
    id
  );
  return created[0];
};

export const updateMarketplacePolicyRepo = async (userId, id, payload) => {
  await ensureMarketplacePolicyTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id", "code" FROM "MarketplacePolicy" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Marketplace policy not found.");
    err.statusCode = 404;
    throw err;
  }

  const d = sanitizePolicyPayload(payload);
  if (!d.marketplaceName) {
    const err = new Error("Marketplace Name is required.");
    err.statusCode = 400;
    throw err;
  }

  await prisma.$executeRawUnsafe(
    `UPDATE "MarketplacePolicy" SET
      "code" = $1,
      "marketplaceName" = $2,
      "zonalShippingCharge" = $3,
      "localShippingCharge" = $4,
      "nationalShippingCharge" = $5,
      "taxOnShipping" = $6,
      "pgCharge" = $7,
      "taxOnPg" = $8,
      "fullfillmentCharge" = $9,
      "taxOnFullfillment" = $10,
      "otherCharge" = $11,
      "taxOnOther" = $12,
      "paymentDueDuration" = $13,
      "returnPendingDues" = $14,
      "paymentSchedule" = $15,
      "claimReturnDeliveredDays" = $16,
      "claimRtoDispatchedDays" = $17,
      "claimBuyerReturnApproveDays" = $18,
      "commissionStructures" = $19::jsonb,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $20 AND "userId" = $21`,
    d.code || existing[0].code,
    d.marketplaceName,
    d.zonalShippingCharge,
    d.localShippingCharge,
    d.nationalShippingCharge,
    d.taxOnShipping,
    d.pgCharge,
    d.taxOnPg,
    d.fullfillmentCharge,
    d.taxOnFullfillment,
    d.otherCharge,
    d.taxOnOther,
    d.paymentDueDuration,
    d.returnPendingDues,
    d.paymentSchedule,
    d.claimReturnDeliveredDays,
    d.claimRtoDispatchedDays,
    d.claimBuyerReturnApproveDays,
    d.commissionStructures,
    id,
    userId
  );

  const updated = await prisma.$queryRawUnsafe(
    `SELECT * FROM "MarketplacePolicy" WHERE "id" = $1`,
    id
  );
  return updated[0];
};

export const deleteMarketplacePolicyRepo = async (userId, id) => {
  await ensureMarketplacePolicyTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "MarketplacePolicy" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Marketplace policy not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "MarketplacePolicy" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
