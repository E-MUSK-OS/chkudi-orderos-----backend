import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePurchaseIndentTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PurchaseIndent" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "variantId" TEXT NOT NULL,
      "productId" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "productName" TEXT NOT NULL DEFAULT '',
      "category" TEXT NOT NULL DEFAULT '',
      "currentStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "selected" BOOLEAN NOT NULL DEFAULT FALSE,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseIndent_userId_variantId_key"
    ON "PurchaseIndent" ("userId", "variantId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_purchase_indent_user_id"
    ON "PurchaseIndent" ("userId");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function mapRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    variantId: row.variantId,
    productId: row.productId || "",
    productSku: row.productSku || "",
    productName: row.productName || "",
    category: row.category || "",
    currentStock: Number(row.currentStock || 0),
    roStock: Number(row.roStock || 0),
    cost: Number(row.cost || 0),
    selected: Boolean(row.selected),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getPurchaseIndentsRepo = async (userId) => {
  await ensurePurchaseIndentTable();

  // Single bulk SQL upsert from ProductVariant + Product + ProductInventory
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PurchaseIndent" (
       "id", "userId", "variantId", "productId", "productSku",
       "productName", "category", "currentStock", "roStock", "cost", "updatedAt"
     )
     SELECT
       md5($1 || ':' || pv."id"),
       $1,
       pv."id",
       COALESCE(pv."productId", ''),
       COALESCE(pv."variantSku", ''),
       COALESCE(p."productName", pv."variantSku", ''),
       COALESCE(p."category", ''),
       COALESCE(inv."totalAvail", 0),
       COALESCE(NULLIF(inv."maxRo", 0), p."reorderLevelStock", 0),
       COALESCE(pv."cost", 0),
       CURRENT_TIMESTAMP
     FROM "ProductVariant" pv
     LEFT JOIN "Product" p ON p."id" = pv."productId"
     LEFT JOIN (
       SELECT
         "productVariantId",
         SUM(COALESCE("availableStock", 0))::double precision AS "totalAvail",
         MAX(COALESCE("reorderLevel", 0))::double precision AS "maxRo"
       FROM "ProductInventory"
       WHERE "userId" = $1
       GROUP BY "productVariantId"
     ) inv ON inv."productVariantId" = pv."id"
     WHERE pv."userId" = $1 AND pv."isActive" = true
     ON CONFLICT ("userId", "variantId")
     DO UPDATE SET
       "productId" = EXCLUDED."productId",
       "productSku" = EXCLUDED."productSku",
       "productName" = EXCLUDED."productName",
       "category" = EXCLUDED."category",
       "currentStock" = EXCLUDED."currentStock",
       "roStock" = CASE WHEN "PurchaseIndent"."roStock" = 0 THEN EXCLUDED."roStock" ELSE "PurchaseIndent"."roStock" END,
       "cost" = EXCLUDED."cost",
       "updatedAt" = CURRENT_TIMESTAMP`,
    userId
  );

  await prisma.$executeRawUnsafe(
    `DELETE FROM "PurchaseIndent" pi
     WHERE pi."userId" = $1
       AND NOT EXISTS (
         SELECT 1 FROM "ProductVariant" pv
         WHERE pv."id" = pi."variantId" AND pv."userId" = $1 AND pv."isActive" = true
       )`,
    userId
  );

  const rows = await safeQuery(
    `SELECT * FROM "PurchaseIndent" WHERE "userId" = $1 ORDER BY "productSku" ASC`,
    [userId]
  );
  const items = (rows || []).map(mapRow);
  const categories = Array.from(
    new Set(items.map((i) => i.category).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  return { items, categories };
};

export const updatePurchaseIndentRepo = async (userId, id, payload) => {
  await ensurePurchaseIndentTable();
  const sets = [];
  const params = [id, userId];
  let idx = 3;

  if (payload.roStock !== undefined) {
    sets.push(`"roStock" = $${idx++}`);
    params.push(Math.max(0, Number(payload.roStock || 0)));
  }
  if (payload.selected !== undefined) {
    sets.push(`"selected" = $${idx++}`);
    params.push(Boolean(payload.selected));
  }
  if (sets.length === 0) {
    const existing = await safeQuery(
      `SELECT * FROM "PurchaseIndent" WHERE "id" = $1 AND "userId" = $2`,
      [id, userId]
    );
    return existing?.[0] ? mapRow(existing[0]) : { id };
  }

  sets.push(`"updatedAt" = CURRENT_TIMESTAMP`);
  await prisma.$executeRawUnsafe(
    `UPDATE "PurchaseIndent" SET ${sets.join(", ")} WHERE "id" = $1 AND "userId" = $2`,
    ...params
  );

  const updated = await safeQuery(
    `SELECT * FROM "PurchaseIndent" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated?.[0] ? mapRow(updated[0]) : { id };
};

export const getPurchaseIndentHistoryRepo = async (userId, sku) => {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return [];

  const poRows = await safeQuery(
    `SELECT po."orderNo" AS "docNo", po."orderDate" AS "docDate", po."supplierName" AS "partyName",
            poi."orderedQty" AS "qty", poi."rate" AS "rate", poi."amount" AS "amount",
            'Purchase Order' AS "source"
     FROM "PurchaseOrderItem" poi
     INNER JOIN "PurchaseOrder" po ON po."id" = poi."orderId"
     WHERE po."userId" = $1 AND LOWER(poi."sku") = LOWER($2)
     ORDER BY po."orderDate" DESC
     LIMIT 30`,
    [userId, cleanSku]
  );

  return (poRows || []).map((r) => ({
    docNo: r.docNo || "-",
    docDate: r.docDate,
    partyName: r.partyName || "-",
    qty: Number(r.qty || 0),
    rate: Number(r.rate || 0),
    amount: Number(r.amount || 0),
    source: r.source || "Purchase Order",
  }));
};
