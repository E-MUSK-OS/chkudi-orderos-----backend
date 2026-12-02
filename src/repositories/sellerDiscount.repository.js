import crypto from "crypto";
import prisma from "../config/prisma.js";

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

  const [records, dbMarketplaces, skuRows] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "SellerDiscount" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    prisma.marketplace.findMany({
      where: { isActive: true },
      select: { marketplaceName: true },
      orderBy: { marketplaceName: "asc" },
    }),
    prisma.$queryRawUnsafe(
      `
      SELECT DISTINCT sku FROM (
        SELECT NULLIF(TRIM("sku"), '') AS sku FROM "Product" WHERE "userId" = $1
        UNION
        SELECT NULLIF(TRIM("masterSku"), '') AS sku FROM "Product" WHERE "userId" = $1
        UNION
        SELECT NULLIF(TRIM(pv."variantSku"), '') AS sku
        FROM "ProductVariant" pv
        INNER JOIN "Product" p ON p."id" = pv."productId"
        WHERE p."userId" = $1
        UNION
        SELECT NULLIF(TRIM("shortSku"), '') AS sku FROM "SkuMapping" WHERE "userId" = $1
        UNION
        SELECT NULLIF(TRIM("ordercookSku"), '') AS sku FROM "SkuMapping" WHERE "userId" = $1
        UNION
        SELECT NULLIF(TRIM("fullSku"), '') AS sku FROM "SkuMapping" WHERE "userId" = $1
        UNION
        SELECT NULLIF(TRIM(oi."sellerSku"), '') AS sku
        FROM "OrderItem" oi
        INNER JOIN "Order" o ON o."id" = oi."orderId"
        WHERE o."userId" = $1
        UNION
        SELECT NULLIF(TRIM(oi."sku"), '') AS sku
        FROM "OrderItem" oi
        INNER JOIN "Order" o ON o."id" = oi."orderId"
        WHERE o."userId" = $1
      ) t
      WHERE sku IS NOT NULL
      ORDER BY sku ASC
      `,
      userId
    ),
  ]);

  const marketplaces = dbMarketplaces
    .map((m) => m.marketplaceName?.trim())
    .filter(Boolean);

  const subSkus = Array.isArray(skuRows)
    ? skuRows.map((r) => r.sku).filter(Boolean)
    : [];

  return {
    records: Array.isArray(records) ? records : [],
    marketplaces,
    subSkus,
  };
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
