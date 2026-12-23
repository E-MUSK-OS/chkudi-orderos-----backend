import prisma from "../config/prisma.js";

let tableEnsured = false;

/**
 * Ensures the Myntra_Discounts table exists in PostgreSQL.
 */
export async function ensureMyntraDiscountTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Myntra_Discounts" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "marketplaceAccountId" TEXT,
      "accountLabel" TEXT,
      "sku" TEXT NOT NULL,
      "discountType" TEXT NOT NULL DEFAULT 'FlatPercent',
      "discount" DOUBLE PRECISION NOT NULL,
      "startDate" TIMESTAMP(3) NOT NULL,
      "endDate" TIMESTAMP(3) NOT NULL,
      "startDateStr" TEXT NOT NULL,
      "endDateStr" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "syncStatus" TEXT NOT NULL DEFAULT 'SYNCED',
      "syncMessage" TEXT,
      "rawResponse" JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Myntra_Discounts_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Myntra_Discounts_userId_idx" ON "Myntra_Discounts"("userId");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Myntra_Discounts_marketplaceAccountId_idx" ON "Myntra_Discounts"("marketplaceAccountId");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Myntra_Discounts_sku_idx" ON "Myntra_Discounts"("sku");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Myntra_Discounts_status_idx" ON "Myntra_Discounts"("status");`);
  tableEnsured = true;
}

export async function listMyntraDiscountRows(userId) {
  await ensureMyntraDiscountTable();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "Myntra_Discounts" WHERE "userId" = $1 ORDER BY "updatedAt" DESC, "createdAt" DESC`,
    userId
  );
  return Array.isArray(rows) ? rows : [];
}

export async function findMyntraDiscountById(userId, id) {
  await ensureMyntraDiscountTable();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "Myntra_Discounts" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function upsertMyntraDiscountRow({
  id,
  userId,
  marketplaceAccountId,
  accountLabel,
  sku,
  discountType,
  discount,
  startDate,
  endDate,
  startDateStr,
  endDateStr,
  status,
  syncStatus,
  syncMessage,
  rawResponse,
}) {
  await ensureMyntraDiscountTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "Myntra_Discounts"
     WHERE "userId" = $1 AND "sku" = $2 AND COALESCE("marketplaceAccountId", '') = COALESCE($3, '')
     LIMIT 1`,
    userId,
    sku,
    marketplaceAccountId || ""
  );

  const jsonPayload = rawResponse ? JSON.stringify(rawResponse) : null;

  if (Array.isArray(existing) && existing.length > 0) {
    const targetId = existing[0].id;
    const updated = await prisma.$queryRawUnsafe(
      `UPDATE "Myntra_Discounts"
       SET "accountLabel" = $2,
           "discountType" = $3,
           "discount" = $4,
           "startDate" = $5,
           "endDate" = $6,
           "startDateStr" = $7,
           "endDateStr" = $8,
           "status" = $9,
           "syncStatus" = $10,
           "syncMessage" = $11,
           "rawResponse" = $12::jsonb,
           "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $1
       RETURNING *`,
      targetId,
      accountLabel || null,
      discountType || "FlatPercent",
      Number(discount),
      startDate,
      endDate,
      startDateStr,
      endDateStr,
      status,
      syncStatus || "SYNCED",
      syncMessage || null,
      jsonPayload
    );
    return updated?.[0] || null;
  }

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "Myntra_Discounts" (
       "id", "userId", "marketplaceAccountId", "accountLabel", "sku",
       "discountType", "discount", "startDate", "endDate",
       "startDateStr", "endDateStr", "status", "syncStatus", "syncMessage", "rawResponse",
       "createdAt", "updatedAt"
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9,
       $10, $11, $12, $13, $14, $15::jsonb,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     )
     RETURNING *`,
    id,
    userId,
    marketplaceAccountId || null,
    accountLabel || null,
    sku,
    discountType || "FlatPercent",
    Number(discount),
    startDate,
    endDate,
    startDateStr,
    endDateStr,
    status,
    syncStatus || "SYNCED",
    syncMessage || null,
    jsonPayload
  );
  return inserted?.[0] || null;
}

export async function deleteMyntraDiscountRow(userId, id) {
  await ensureMyntraDiscountTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "Myntra_Discounts" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  return Array.isArray(rows) && rows.length > 0;
}
