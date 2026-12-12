import crypto from "crypto";
import prisma from "../config/prisma.js";
import { RETIRED_DEFAULT_PRODUCT_CATEGORIES } from "../constants/productCategories.js";
import {
  getMarketPlaceAllInfoListRepo,
  getMarketPlaceAllInfoByNameRepo,
} from "./webstore.repository.js";

let tableEnsured = false;

async function ensureMarketplacePolicyTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MarketplacePolicy" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "marketPlaceInfoId" TEXT,
      "code" TEXT NOT NULL DEFAULT '1',
      "marketplaceName" TEXT NOT NULL,
      "category" TEXT,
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
      "paymentDueDuration" INTEGER NOT NULL DEFAULT 0,
      "returnPendingDues" INTEGER NOT NULL DEFAULT 0,
      "paymentSchedule" INTEGER NOT NULL DEFAULT 0,
      "claimReturnDeliveredDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "claimRtoDispatchedDays" INTEGER NOT NULL DEFAULT 0,
      "claimBuyerReturnApproveDays" INTEGER NOT NULL DEFAULT 0,
      "commissionStructures" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MarketplacePolicy_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "MarketplacePolicy" ADD COLUMN IF NOT EXISTS "category" TEXT
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "MarketplacePolicy" ADD COLUMN IF NOT EXISTS "marketPlaceInfoId" TEXT
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplacePolicy_userId_idx" ON "MarketplacePolicy" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplacePolicy_marketPlaceInfoId_idx" ON "MarketplacePolicy" ("marketPlaceInfoId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplacePolicy_marketplaceName_idx" ON "MarketplacePolicy" ("marketplaceName")
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "MarketplacePolicy" AS mp
    SET "marketPlaceInfoId" = mpi."id"
    FROM "MarketPlaceAllInfo" AS mpi
    WHERE mp."marketPlaceInfoId" IS NULL
      AND LOWER(TRIM(mp."marketplaceName")) = LOWER(TRIM(mpi."marketplacename"))
  `);
  tableEnsured = true;
}

function attachMarketplaceMedia(policy, infoById, infoByName) {
  if (!policy) return policy;
  const info =
    (policy.marketPlaceInfoId && infoById.get(policy.marketPlaceInfoId)) ||
    infoByName.get((policy.marketplaceName || "").trim().toLowerCase()) ||
    null;
  return {
    ...policy,
    marketPlaceInfoId: policy.marketPlaceInfoId || info?.id || null,
    marketplaceLogo: info?.logoUrl || null,
    marketplaceAvtar: info?.avtarUrl || null,
  };
}

export const getMarketplacePoliciesRepo = async (userId) => {
  await ensureMarketplacePolicyTable();

  const [policies, allInfoList, dropdownCategories, productCategories] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "MarketplacePolicy" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    getMarketPlaceAllInfoListRepo(),
    prisma.dropdownOption.findMany({
      where: {
        userId,
        field: { equals: "category", mode: "insensitive" },
        isActive: true,
      },
      select: { value: true },
      orderBy: { value: "asc" },
    }),
    prisma.product.findMany({
      where: { userId },
      select: { category: true },
      distinct: ["category"],
    }),
  ]);

  const marketplaceInfos = (allInfoList || []).map((m) => ({
    id: m.id,
    marketplacename: m.marketplacename,
    logoUrl: m.logoUrl || null,
    avtarUrl: m.avtarUrl || null,
  }));

  const infoById = new Map(marketplaceInfos.map((m) => [m.id, m]));
  const infoByName = new Map(
    marketplaceInfos.map((m) => [m.marketplacename.trim().toLowerCase(), m])
  );

  const hydratedPolicies = (Array.isArray(policies) ? policies : []).map((p) =>
    attachMarketplaceMedia(p, infoById, infoByName)
  );

  const categorySet = new Set();
  for (const d of dropdownCategories || []) {
    const value = d.value?.trim();
    if (value && !RETIRED_DEFAULT_PRODUCT_CATEGORIES.has(value.toLowerCase())) {
      categorySet.add(value);
    }
  }
  for (const p of productCategories || []) {
    if (p.category?.trim()) categorySet.add(p.category.trim());
  }
  for (const pol of hydratedPolicies) {
    if (pol.category?.trim()) categorySet.add(pol.category.trim());
  }

  return {
    policies: hydratedPolicies,
    marketplaces: marketplaceInfos.map((m) => m.marketplacename),
    marketplaceInfos,
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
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
    category: String(payload.category || "").trim() || null,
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
    paymentDueDuration: intNum(payload.paymentDueDuration, 0),
    returnPendingDues: intNum(payload.returnPendingDues, 0),
    paymentSchedule: intNum(payload.paymentSchedule, 0),
    claimReturnDeliveredDays: num(payload.claimReturnDeliveredDays, 0),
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

  const matchedInfo = await getMarketPlaceAllInfoByNameRepo(d.marketplaceName).catch(() => null);
  const marketPlaceInfoId = matchedInfo?.id || null;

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
      "id", "userId", "marketPlaceInfoId", "code", "marketplaceName", "category",
      "zonalShippingCharge", "localShippingCharge", "nationalShippingCharge", "taxOnShipping",
      "pgCharge", "taxOnPg", "fullfillmentCharge", "taxOnFullfillment",
      "otherCharge", "taxOnOther", "paymentDueDuration", "returnPendingDues",
      "paymentSchedule", "claimReturnDeliveredDays", "claimRtoDispatchedDays",
      "claimBuyerReturnApproveDays", "commissionStructures", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10,
      $11, $12, $13, $14,
      $15, $16, $17, $18,
      $19, $20, $21,
      $22, $23::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    marketPlaceInfoId,
    code,
    d.marketplaceName,
    d.category,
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
  return {
    ...created[0],
    marketplaceLogo: matchedInfo?.logoUrl || null,
    marketplaceAvtar: matchedInfo?.avtarUrl || null,
  };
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

  const matchedInfo = await getMarketPlaceAllInfoByNameRepo(d.marketplaceName).catch(() => null);
  const marketPlaceInfoId = matchedInfo?.id || null;

  await prisma.$executeRawUnsafe(
    `UPDATE "MarketplacePolicy" SET
      "marketPlaceInfoId" = $1,
      "code" = $2,
      "marketplaceName" = $3,
      "category" = $4,
      "zonalShippingCharge" = $5,
      "localShippingCharge" = $6,
      "nationalShippingCharge" = $7,
      "taxOnShipping" = $8,
      "pgCharge" = $9,
      "taxOnPg" = $10,
      "fullfillmentCharge" = $11,
      "taxOnFullfillment" = $12,
      "otherCharge" = $13,
      "taxOnOther" = $14,
      "paymentDueDuration" = $15,
      "returnPendingDues" = $16,
      "paymentSchedule" = $17,
      "claimReturnDeliveredDays" = $18,
      "claimRtoDispatchedDays" = $19,
      "claimBuyerReturnApproveDays" = $20,
      "commissionStructures" = $21::jsonb,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $22 AND "userId" = $23`,
    marketPlaceInfoId,
    d.code || existing[0].code,
    d.marketplaceName,
    d.category,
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
  return {
    ...updated[0],
    marketplaceLogo: matchedInfo?.logoUrl || null,
    marketplaceAvtar: matchedInfo?.avtarUrl || null,
  };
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
