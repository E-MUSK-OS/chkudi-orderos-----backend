import { buildCountEvent } from "../utils/stockCountTiming.js";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { sendStockCountCompletionNotifications } from "./inventoryNotification.service.js";
import { getWorkspaceStockVariationThreshold } from "./clientConfiguration.service.js";
import { clearPendingVariationApproval } from "./stockVariationApproval.service.js";

let tableEnsured = false;

// Keep the prepared statement result stable when the table gains columns.
const sessionColumns = Prisma.sql`
  "id", "ownerId", "staffUserId", "warehouseId", "warehouseName",
  "status", "startedAt", "completedAt", "durationSeconds", "productsCounted",
  "totalUnitsCounted", "countedVariantIds", "createdAt", "updatedAt", "variantTimings"
`;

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
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "StockCountSession" ADD COLUMN IF NOT EXISTS "variantTimings" JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  tableEnsured = true;
}

export const getActiveCountSessionService = async (ownerId, staffUserId) => {
  await ensureStockCountTable();
  const rows = await prisma.$queryRaw`
    SELECT ${sessionColumns} FROM "StockCountSession"
    WHERE "ownerId" = ${ownerId} AND "staffUserId" = ${staffUserId}
      AND "status" = 'IN_PROGRESS'
    ORDER BY "startedAt" DESC
    LIMIT 1
  `;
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

  const [created] = await prisma.$queryRaw`
    INSERT INTO "StockCountSession" (
      "id", "ownerId", "staffUserId", "warehouseId", "warehouseName",
      "status", "startedAt", "createdAt", "updatedAt"
    ) VALUES (${id}, ${ownerId}, ${staffUserId}, ${cleanWarehouseId}, ${cleanWarehouseName},
              'IN_PROGRESS', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING ${sessionColumns}
  `;
  return created;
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

  // Serialize Done events and use one database timestamp for both interval boundaries.
  return prisma.$transaction(async (tx) => {
    const [session] = await tx.$queryRaw`
      SELECT ${sessionColumns} FROM "StockCountSession"
      WHERE "id" = ${sessionId} AND "ownerId" = ${ownerId}
        AND "staffUserId" = ${staffUserId} AND "status" = 'IN_PROGRESS'
      FOR UPDATE
    `;
    if (!session) throw new AppError("Active stock count session not found.", 404);

    const [variant] = await tx.$queryRaw`
      SELECT v."variantSku", LOCALTIMESTAMP(3) AS "finishedAt"
      FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
      WHERE v."id" = ${cleanVariantId} AND p."userId" = ${ownerId}
    `;
    if (!variant) throw new AppError("Product variant not found.", 404);

    const event = buildCountEvent(session, cleanVariantId, variant.variantSku, safeQty, variant.finishedAt);
    if (!event) return session;

    // If the confirmed count is within the variation threshold, clear any stale pending approval.
    const variationThreshold = await getWorkspaceStockVariationThreshold(ownerId);
    const invRow = await tx.productInventory.findFirst({
      where: {
        userId: ownerId,
        productVariantId: cleanVariantId,
        ...(session.warehouseId ? { warehouseId: session.warehouseId } : {}),
      },
      select: { id: true, totalStock: true },
    });
    if (invRow) {
      const sheetStock = Number(invRow.totalStock ?? 0);
      if (variationThreshold === 0 || Math.abs(safeQty - sheetStock) < variationThreshold) {
        await clearPendingVariationApproval({
          ownerId,
          inventoryId: invRow.id,
          tx,
        });
      }
    }
    const [updated] = await tx.$queryRaw`
      UPDATE "StockCountSession"
      SET "totalUnitsCounted" = "totalUnitsCounted" + ${event.unitsDelta}::int,
          "countedVariantIds" = ${event.ids}::text[],
          "productsCounted" = ${event.ids.length}::int,
          "variantTimings" = "variantTimings" || ${JSON.stringify([event.timing])}::jsonb,
          "updatedAt" = ${event.timing.endedAt}::timestamp
      WHERE "id" = ${sessionId}
      RETURNING ${sessionColumns}
    `;
    return updated;
  });
};

export const completeCountSessionService = async (
  ownerId,
  staffUserId,
  sessionId,
) => {
  await ensureStockCountTable();
  const updated = await prisma.$queryRaw`
    UPDATE "StockCountSession"
     SET "status" = 'COMPLETED',
         "completedAt" = CURRENT_TIMESTAMP,
         "durationSeconds" = GREATEST(0, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - "startedAt"))::int),
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = ${sessionId}
       AND "ownerId" = ${ownerId}
       AND "staffUserId" = ${staffUserId}
       AND "status" = 'IN_PROGRESS'
     RETURNING ${sessionColumns}
  `;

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
    if (!String(endDate).includes("T")) {
      end.setHours(23, 59, 59, 999);
    }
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
       s."variantTimings",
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

export const deleteCountSessionService = async (ownerId, sessionId) => {
  await ensureStockCountTable();
  const deleted = await prisma.$executeRawUnsafe(
    `DELETE FROM "StockCountSession"
     WHERE "id" = $1 AND "ownerId" = $2`,
    sessionId,
    ownerId,
  );
  if (!deleted) {
    throw new AppError("Stock count session not found.", 404);
  }
  return { id: sessionId };
};
