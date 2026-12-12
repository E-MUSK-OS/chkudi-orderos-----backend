import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureMarketPlaceAllInfoSeededRepo } from "./webstore.repository.js";

let tableEnsured = false;

async function ensureSellerDiscountTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SellerDiscount" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "marketplaceName" TEXT NOT NULL,
      "marketplaceSubSku" TEXT NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "fromDate" TIMESTAMP(3),
      "toDate" TIMESTAMP(3),
      "discountPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SellerDiscount_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "SellerDiscount_userId_idx" ON "SellerDiscount" ("userId")
  `);
  tableEnsured = true;
}

function parseOptionalDate(val) {
  if (val === null || val === undefined || String(val).trim() === "") {
    return null;
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) {
    const err = new Error(`Invalid date value: ${val}`);
    err.statusCode = 400;
    throw err;
  }
  return d;
}

function sanitizeDiscountPayload(payload = {}) {
  const marketplaceName = String(payload.marketplaceName || "").trim();
  const marketplaceSubSku = String(payload.marketplaceSubSku || "").trim();
  const isActive = payload.isActive === undefined ? true : Boolean(payload.isActive);
  const fromDate = parseOptionalDate(payload.fromDate);
  const toDate = parseOptionalDate(payload.toDate);
  const rawDiscount = Number(payload.discountPercent);
  const discountPercent = Number.isFinite(rawDiscount) ? rawDiscount : 0;

  return {
    marketplaceName,
    marketplaceSubSku,
    isActive,
    fromDate,
    toDate,
    discountPercent,
  };
}

export const getSellerDiscountsRepo = async (userId) => {
  await ensureSellerDiscountTable();

  const [records, marketplaceInfos, registeredWebstores] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "SellerDiscount" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    ensureMarketPlaceAllInfoSeededRepo().then(() =>
      prisma.marketPlaceAllInfo.findMany({
        select: { marketplacename: true },
        orderBy: [{ displayOrder: "asc" }, { marketplacename: "asc" }],
      })
    ),
    prisma.webstore.findMany({
      where: { userId },
      select: { marketplaceName: true },
      distinct: ["marketplaceName"],
    }),
  ]);

  const registeredMarketplaceNames = new Set(
    registeredWebstores
      .map((store) => store.marketplaceName?.trim().toLowerCase())
      .filter(Boolean)
  );
  const marketplaces = marketplaceInfos
    .map((m) => m.marketplacename?.trim())
    .filter((name) => name && registeredMarketplaceNames.has(name.toLowerCase()));

  return {
    records: Array.isArray(records) ? records : [],
    marketplaces,
    subSkus: [],
  };
};

export const getSellerDiscountSubSkusRepo = async (userId, marketplaceName) => {
  await ensureSellerDiscountTable();
  const name = String(marketplaceName || "").trim();
  if (!name) return [];
  const marketplaceInfo = await prisma.marketPlaceAllInfo.findFirst({
    where: { marketplacename: { equals: name, mode: "insensitive" } },
    select: { marketplacename: true },
  });
  if (!marketplaceInfo) return [];
  const rows = await prisma.$queryRawUnsafe(
    `SELECT DISTINCT sku FROM (
      SELECT NULLIF(TRIM(p."sku"), '') AS sku
      FROM "Product" p WHERE p."userId" = $1 AND LOWER(TRIM(COALESCE(p."marketplace", ''))) = LOWER(TRIM($2))
      UNION
      SELECT NULLIF(TRIM(p."masterSku"), '') AS sku
      FROM "Product" p WHERE p."userId" = $1 AND LOWER(TRIM(COALESCE(p."marketplace", ''))) = LOWER(TRIM($2))
      UNION
      SELECT NULLIF(TRIM(pv."variantSku"), '') AS sku
      FROM "ProductVariant" pv INNER JOIN "Product" p ON p."id" = pv."productId"
      WHERE p."userId" = $1 AND LOWER(TRIM(COALESCE(p."marketplace", ''))) = LOWER(TRIM($2))
    ) t WHERE sku IS NOT NULL ORDER BY sku ASC`,
    userId,
    marketplaceInfo.marketplacename
  );
  return Array.isArray(rows) ? rows.map((r) => r.sku).filter(Boolean) : [];
};

export const createSellerDiscountRepo = async (userId, payload) => {
  await ensureSellerDiscountTable();
  const d = sanitizeDiscountPayload(payload);

  if (!d.marketplaceName) {
    const err = new Error("Marketplace Name is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!d.marketplaceSubSku) {
    const err = new Error("Marketplace Sub SKU is required.");
    err.statusCode = 400;
    throw err;
  }
  const marketplaceInfo = await prisma.marketPlaceAllInfo.findFirst({
    where: { marketplacename: { equals: d.marketplaceName, mode: "insensitive" } },
    select: { marketplacename: true },
  });
  if (!marketplaceInfo) {
    const err = new Error("Please select a marketplace from the available list.");
    err.statusCode = 400;
    throw err;
  }
  const registeredWebstore = await prisma.webstore.findFirst({
    where: {
      userId,
      marketplaceName: { equals: marketplaceInfo.marketplacename, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (!registeredWebstore) {
    const err = new Error("Please register a webstore for this marketplace first.");
    err.statusCode = 400;
    throw err;
  }
  const associatedSkus = await getSellerDiscountSubSkusRepo(
    userId,
    marketplaceInfo.marketplacename
  );
  if (!associatedSkus.some((sku) => sku.toLowerCase() === d.marketplaceSubSku.toLowerCase())) {
    const err = new Error("Please select a Sub SKU associated with this marketplace.");
    err.statusCode = 400;
    throw err;
  }
  if (d.discountPercent < 0 || d.discountPercent > 100) {
    const err = new Error("Discount % must be between 0 and 100.");
    err.statusCode = 400;
    throw err;
  }
  if (d.fromDate && d.toDate && d.toDate < d.fromDate) {
    const err = new Error("To Date cannot be earlier than From Date.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "SellerDiscount" (
      "id", "userId", "marketplaceName", "marketplaceSubSku",
      "isActive", "fromDate", "toDate", "discountPercent",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, $8,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    d.marketplaceName,
    d.marketplaceSubSku,
    d.isActive,
    d.fromDate,
    d.toDate,
    d.discountPercent
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT * FROM "SellerDiscount" WHERE "id" = $1`,
    id
  );
  return created[0];
};

export const updateSellerDiscountRepo = async (userId, id, payload) => {
  await ensureSellerDiscountTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT * FROM "SellerDiscount" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Seller discount record not found.");
    err.statusCode = 404;
    throw err;
  }

  const current = existing[0];
  const merged = {
    marketplaceName: payload.marketplaceName ?? current.marketplaceName,
    marketplaceSubSku: payload.marketplaceSubSku ?? current.marketplaceSubSku,
    isActive: payload.isActive !== undefined ? payload.isActive : current.isActive,
    fromDate: payload.fromDate !== undefined ? payload.fromDate : current.fromDate,
    toDate: payload.toDate !== undefined ? payload.toDate : current.toDate,
    discountPercent:
      payload.discountPercent !== undefined
        ? payload.discountPercent
        : current.discountPercent,
  };

  const d = sanitizeDiscountPayload(merged);

  if (!d.marketplaceName) {
    const err = new Error("Marketplace Name is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!d.marketplaceSubSku) {
    const err = new Error("Marketplace Sub SKU is required.");
    err.statusCode = 400;
    throw err;
  }
  if (d.discountPercent < 0 || d.discountPercent > 100) {
    const err = new Error("Discount % must be between 0 and 100.");
    err.statusCode = 400;
    throw err;
  }
  if (d.fromDate && d.toDate && d.toDate < d.fromDate) {
    const err = new Error("To Date cannot be earlier than From Date.");
    err.statusCode = 400;
    throw err;
  }

  await prisma.$executeRawUnsafe(
    `UPDATE "SellerDiscount" SET
      "marketplaceName" = $1,
      "marketplaceSubSku" = $2,
      "isActive" = $3,
      "fromDate" = $4,
      "toDate" = $5,
      "discountPercent" = $6,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $7 AND "userId" = $8`,
    d.marketplaceName,
    d.marketplaceSubSku,
    d.isActive,
    d.fromDate,
    d.toDate,
    d.discountPercent,
    id,
    userId
  );

  const updated = await prisma.$queryRawUnsafe(
    `SELECT * FROM "SellerDiscount" WHERE "id" = $1`,
    id
  );
  return updated[0];
};

export const deleteSellerDiscountRepo = async (userId, id) => {
  await ensureSellerDiscountTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "SellerDiscount" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Seller discount record not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "SellerDiscount" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
