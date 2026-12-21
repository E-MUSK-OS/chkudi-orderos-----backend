import crypto from "crypto";
import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { sendStockCountCompletionNotifications } from "./inventoryNotification.service.js";

let tableEnsured = false;

async function ensureStockCountTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StockCountSession" (
      "id" TEXT NOT NULL,
      "ownerId" TEXT NOT NULL,
      "staffUserId" TEXT NOT NULL,
      "warehouseId" TEXT,
      "warehouseName" TEXT,
      "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
      "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "completedAt" TIMESTAMP(3),
      "durationSeconds" INTEGER NOT NULL DEFAULT 0,
      "productsCounted" INTEGER NOT NULL DEFAULT 0,
      "totalUnitsCounted" INTEGER NOT NULL DEFAULT 0,
      "countedVariantIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StockCountSession_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StockCountSession_ownerId_status_idx"
    ON "StockCountSession" ("ownerId", "status")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StockCountSession_ownerId_startedAt_idx"
    ON "StockCountSession" ("ownerId", "startedAt")
  `);
  tableEnsured = true;
}

export const getActiveCountSessionService = async (ownerId, staffUserId) => {
  await ensureStockCountTable();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT s.*
     FROM "StockCountSession" s
     WHERE s."ownerId" = $1
       AND s."staffUserId" = $2
       AND s."status" = 'IN_PROGRESS'
     ORDER BY s."startedAt" DESC
     LIMIT 1`,
    ownerId,
    staffUserId,
  );
  return rows[0] || null;
};

export const hasActiveCountSessionForOwner = async (ownerId) => {
  await ensureStockCountTable();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "id"
     FROM "StockCountSession"
     WHERE "ownerId" = $1
       AND "status" = 'IN_PROGRESS'
     LIMIT 1`,
    ownerId,
  );
  return rows.length > 0;
};

export const startCountSessionService = async (
  ownerId,
  staffUserId,
  { warehouseId = null, warehouseName = null } = {},
) => {
  await ensureStockCountTable();
  const existing = await getActiveCountSessionService(ownerId, staffUserId);
  if (existing) {
    return existing;
  }

  const id = crypto.randomUUID();
  const cleanWarehouseId = warehouseId ? String(warehouseId).trim() : null;
  const cleanWarehouseName = warehouseName ? String(warehouseName).trim() : null;

  await prisma.$executeRawUnsafe(
    `INSERT INTO "StockCountSession" (
      "id", "ownerId", "staffUserId", "warehouseId", "warehouseName",
      "status", "startedAt", "createdAt", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    id,
    ownerId,
    staffUserId,
    cleanWarehouseId,
    cleanWarehouseName,
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT * FROM "StockCountSession" WHERE "id" = $1`,
    id,
  );
  return created[0];
};

export const recordCountSessionVariantService = async (
  ownerId,
  staffUserId,
  sessionId,
  { variantId, quantity = 0 } = {},
) => {
  await ensureStockCountTable();
  const cleanVariantId = String(variantId || "").trim();
  if (!cleanVariantId) {
    throw new AppError("variantId is required.", 400);
  }
  const safeQty = Math.max(0, Math.floor(Number(quantity) || 0));

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "StockCountSession"
     SET "totalUnitsCounted" = CASE
           WHEN $1 = ANY("countedVariantIds") THEN "totalUnitsCounted"
           ELSE "totalUnitsCounted" + $2
         END,
         "countedVariantIds" = CASE
           WHEN $1 = ANY("countedVariantIds") THEN "countedVariantIds"
           ELSE array_append("countedVariantIds", $1)
         END,
         "productsCounted" = CASE
           WHEN $1 = ANY("countedVariantIds") THEN COALESCE(array_length("countedVariantIds", 1), 0)
           ELSE COALESCE(array_length("countedVariantIds", 1), 0) + 1
         END,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $3
       AND "ownerId" = $4
       AND "staffUserId" = $5
       AND "status" = 'IN_PROGRESS'
     RETURNING *`,
    cleanVariantId,
    safeQty,
    sessionId,
    ownerId,
    staffUserId,
  );

  if (!updated || updated.length === 0) {
    throw new AppError("Active stock count session not found.", 404);
  }
  const completedSession = updated[0];
  try {
    await sendStockCountCompletionNotifications(ownerId, completedSession);
  } catch (err) {
    console.error("Failed to send stock count completion notifications:", err);
  }
  return completedSession;
};

export const completeCountSessionService = async (
  ownerId,
  staffUserId,
  sessionId,
) => {
  await ensureStockCountTable();
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "StockCountSession"
     SET "status" = 'COMPLETED',
         "completedAt" = CURRENT_TIMESTAMP,
         "durationSeconds" = GREATEST(0, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - "startedAt"))::int),
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1
       AND "ownerId" = $2
       AND "staffUserId" = $3
       AND "status" = 'IN_PROGRESS'
     RETURNING *`,
    sessionId,
    ownerId,
    staffUserId,
  );

  if (!updated || updated.length === 0) {
    throw new AppError("Active stock count session not found.", 404);
  }
  const completedSession = updated[0];
  try {
    await sendStockCountCompletionNotifications(ownerId, completedSession);
  } catch (err) {
    console.error("Failed to send stock count completion notifications:", err);
  }
  return completedSession;
};

export const getCountSessionsReportService = async (
  ownerId,
  { startDate, endDate, staffUserId, warehouseId, status } = {},
) => {
  await ensureStockCountTable();

  const conditions = [`s."ownerId" = $1`];
  const params = [ownerId];

  if (startDate) {
    params.push(new Date(startDate));
    conditions.push(`s."startedAt" >= $${params.length}`);
  }
  if (endDate) {
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
    params.push(end);
    conditions.push(`s."startedAt" <= $${params.length}`);
  }
  if (staffUserId) {
    params.push(String(staffUserId));
    conditions.push(`s."staffUserId" = $${params.length}`);
  }
  if (warehouseId) {
    params.push(String(warehouseId));
    conditions.push(`s."warehouseId" = $${params.length}`);
  }
  if (status) {
    params.push(String(status).toUpperCase());
    conditions.push(`s."status" = $${params.length}`);
  }

  const whereClause = conditions.join(" AND ");

  const sessions = await prisma.$queryRawUnsafe(
    `SELECT
       s."id",
       s."ownerId",
       s."staffUserId",
       COALESCE(
         NULLIF(TRIM(u."fullName"), ''),
         NULLIF(TRIM(CONCAT(COALESCE(u."firstName", ''), ' ', COALESCE(u."lastName", ''))), ''),
         u."username",
         u."email",
         'User'
       ) AS "staffName",
       u."email" AS "staffEmail",
       u."role" AS "staffRole",
       s."warehouseId",
       s."warehouseName",
       s."status",
       s."startedAt",
       s."completedAt",
       s."durationSeconds",
       s."productsCounted",
       s."totalUnitsCounted"
     FROM "StockCountSession" s
     LEFT JOIN "User" u ON u."id" = s."staffUserId"
     WHERE ${whereClause}
     ORDER BY s."startedAt" DESC
     LIMIT 500`,
    ...params,
  );

  const staffUsers = await prisma.$queryRawUnsafe(
    `SELECT DISTINCT
       s."staffUserId" AS "id",
       COALESCE(
         NULLIF(TRIM(u."fullName"), ''),
         NULLIF(TRIM(CONCAT(COALESCE(u."firstName", ''), ' ', COALESCE(u."lastName", ''))), ''),
         u."username",
         u."email",
         'User'
       ) AS "name"
     FROM "StockCountSession" s
     LEFT JOIN "User" u ON u."id" = s."staffUserId"
     WHERE s."ownerId" = $1
     ORDER BY "name" ASC`,
    ownerId,
  );

  const completed = sessions.filter((s) => s.status === "COMPLETED");
  const totalDurationSeconds = completed.reduce(
    (sum, s) => sum + Number(s.durationSeconds || 0),
    0,
  );
  const totalProductsCounted = sessions.reduce(
    (sum, s) => sum + Number(s.productsCounted || 0),
    0,
  );

  return {
    sessions: sessions.map((s) => ({
      ...s,
      durationSeconds: Number(s.durationSeconds || 0),
      productsCounted: Number(s.productsCounted || 0),
      totalUnitsCounted: Number(s.totalUnitsCounted || 0),
    })),
    staffUsers,
    summary: {
      totalSessions: sessions.length,
      completedSessions: completed.length,
      totalProductsCounted,
      totalDurationSeconds,
      avgDurationSeconds:
        completed.length > 0
          ? Math.round(totalDurationSeconds / completed.length)
          : 0,
    },
  };
};
