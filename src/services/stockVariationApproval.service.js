import crypto from "crypto";
import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { checkInventoryNotifications } from "./inventoryNotification.service.js";
import { hasActiveCountSessionForOwner } from "./stockCountSession.service.js";
import {
  isMyntraMarketplaceEnabled,
  pushMyntraInventoryBestEffort,
} from "../utils/myntraInventorySync.js";

let approvalTableEnsured = false;

export async function ensureStockVariationApprovalTable() {
  if (approvalTableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StockVariationApproval" (
      "id" TEXT NOT NULL,
      "ownerId" TEXT NOT NULL,
      "inventoryId" TEXT NOT NULL,
      "productVariantId" TEXT NOT NULL,
      "warehouseId" TEXT NOT NULL,
      "requestedByUserId" TEXT NOT NULL,
      "sheetStock" INTEGER NOT NULL DEFAULT 0,
      "previousStock" INTEGER NOT NULL DEFAULT 0,
      "requestedStock" INTEGER NOT NULL DEFAULT 0,
      "difference" INTEGER NOT NULL DEFAULT 0,
      "variationThreshold" INTEGER NOT NULL DEFAULT 0,
      "reason" TEXT,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "reviewedByUserId" TEXT,
      "reviewedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StockVariationApproval_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StockVariationApproval_ownerId_status_idx"
    ON "StockVariationApproval" ("ownerId", "status")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StockVariationApproval_inventoryId_status_idx"
    ON "StockVariationApproval" ("inventoryId", "status")
  `);
  approvalTableEnsured = true;
}

export const createOrUpdatePendingVariationApproval = async ({
  ownerId,
  inventoryId,
  productVariantId,
  warehouseId,
  requestedByUserId,
  sheetStock,
  previousStock,
  requestedStock,
  difference,
  variationThreshold,
  reason = null,
}) => {
  await ensureStockVariationApprovalTable();

  const existing = await prisma.$queryRaw`
    SELECT "id" FROM "StockVariationApproval"
    WHERE "ownerId" = ${ownerId}
      AND "inventoryId" = ${inventoryId}
      AND "status" = 'PENDING'
    LIMIT 1
  `;

  if (existing.length > 0) {
    const [updated] = await prisma.$queryRaw`
      UPDATE "StockVariationApproval"
      SET "requestedByUserId" = ${requestedByUserId},
          "sheetStock" = ${sheetStock}::int,
          "previousStock" = ${previousStock}::int,
          "requestedStock" = ${requestedStock}::int,
          "difference" = ${difference}::int,
          "variationThreshold" = ${variationThreshold}::int,
          "reason" = ${reason},
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${existing[0].id}
      RETURNING *
    `;
    return updated;
  }

  const id = crypto.randomUUID();
  const [created] = await prisma.$queryRaw`
    INSERT INTO "StockVariationApproval" (
      "id", "ownerId", "inventoryId", "productVariantId", "warehouseId",
      "requestedByUserId", "sheetStock", "previousStock", "requestedStock",
      "difference", "variationThreshold", "reason", "status", "createdAt", "updatedAt"
    ) VALUES (
      ${id}, ${ownerId}, ${inventoryId}, ${productVariantId}, ${warehouseId},
      ${requestedByUserId}, ${sheetStock}::int, ${previousStock}::int, ${requestedStock}::int,
      ${difference}::int, ${variationThreshold}::int, ${reason}, 'PENDING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING *
  `;
  return created;
};

export const getPendingVariationApprovalsService = async (ownerId) => {
  await ensureStockVariationApprovalTable();
  const rows = await prisma.$queryRaw`
    SELECT
      a."id",
      a."ownerId",
      a."inventoryId",
      a."productVariantId",
      a."warehouseId",
      a."requestedByUserId",
      a."sheetStock",
      a."previousStock",
      a."requestedStock",
      a."difference",
      a."variationThreshold",
      a."reason",
      a."status",
      a."createdAt",
      a."updatedAt",
      pv."variantSku" AS "sku",
      p."masterSku" AS "masterSku",
      p."productName" AS "productName",
      w."warehouseName" AS "warehouseName",
      COALESCE(
        NULLIF(TRIM(u."fullName"), ''),
        NULLIF(TRIM(CONCAT(COALESCE(u."firstName", ''), ' ', COALESCE(u."lastName", ''))), ''),
        u."username",
        u."email",
        'User'
      ) AS "requestedByName"
    FROM "StockVariationApproval" a
    LEFT JOIN "ProductVariant" pv ON pv."id" = a."productVariantId"
    LEFT JOIN "Product" p ON p."id" = pv."productId"
    LEFT JOIN "Warehouse" w ON w."id" = a."warehouseId"
    LEFT JOIN "User" u ON u."id" = a."requestedByUserId"
    WHERE a."ownerId" = ${ownerId}
      AND a."status" = 'PENDING'
    ORDER BY a."updatedAt" DESC
  `;

  return rows.map((r) => ({
    ...r,
    sheetStock: Number(r.sheetStock ?? 0),
    previousStock: Number(r.previousStock ?? 0),
    requestedStock: Number(r.requestedStock ?? 0),
    difference: Number(r.difference ?? 0),
    variationThreshold: Number(r.variationThreshold ?? 0),
  }));
};

export const approveVariationApprovalService = async (
  ownerId,
  reviewerUserId,
  approvalId,
) => {
  await ensureStockVariationApprovalTable();

  let myntraSyncEntry = null;

  const result = await prisma.$transaction(async (tx) => {
    const [approval] = await tx.$queryRaw`
      SELECT * FROM "StockVariationApproval"
      WHERE "id" = ${approvalId}
        AND "ownerId" = ${ownerId}
        AND "status" = 'PENDING'
      FOR UPDATE
    `;

    if (!approval) {
      throw new AppError("Pending variation approval not found.", 404);
    }

    const inventory = await tx.productInventory.findUnique({
      where: { id: approval.inventoryId },
      include: {
        warehouse: true,
        productVariant: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!inventory || inventory.userId !== ownerId) {
      throw new AppError("Inventory record not found.", 404);
    }

    const targetStock = Math.max(0, Number(approval.requestedStock ?? 0));

    const updatedInventory = await tx.productInventory.update({
      where: { id: inventory.id },
      data: { availableStock: targetStock },
      include: {
        warehouse: true,
        productVariant: {
          include: {
            product: true,
          },
        },
      },
    });

    const countingInProgress = await hasActiveCountSessionForOwner(ownerId);
    if (!countingInProgress) {
      const notificationFlags = await checkInventoryNotifications(updatedInventory);
      if (notificationFlags) {
        await tx.productInventory.update({
          where: { id: updatedInventory.id },
          data: notificationFlags,
        });
      }
    }

    const [updatedApproval] = await tx.$queryRaw`
      UPDATE "StockVariationApproval"
      SET "status" = 'APPROVED',
          "reviewedByUserId" = ${reviewerUserId},
          "reviewedAt" = CURRENT_TIMESTAMP,
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${approvalId}
      RETURNING *
    `;

    const myntraSku = isMyntraMarketplaceEnabled(
      updatedInventory?.productVariant?.product?.marketplace,
    )
      ? String(
          updatedInventory?.productVariant?.myntraSku ||
            updatedInventory?.productVariant?.product?.myntraSku ||
            "",
        ).trim()
      : "";
    if (myntraSku) {
      myntraSyncEntry = {
        skuCode: myntraSku,
        warehouseId: updatedInventory?.warehouse?.warehouseCode || "WH1",
        count: targetStock,
      };
    }

    return { approval: updatedApproval, inventory: updatedInventory };
  });

  if (myntraSyncEntry) {
    await pushMyntraInventoryBestEffort(ownerId, [myntraSyncEntry]);
  }

  return result;
};

export const rejectVariationApprovalService = async (
  ownerId,
  reviewerUserId,
  approvalId,
) => {
  await ensureStockVariationApprovalTable();

  const updated = await prisma.$queryRaw`
    UPDATE "StockVariationApproval"
    SET "status" = 'REJECTED',
        "reviewedByUserId" = ${reviewerUserId},
        "reviewedAt" = CURRENT_TIMESTAMP,
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = ${approvalId}
      AND "ownerId" = ${ownerId}
      AND "status" = 'PENDING'
    RETURNING *
  `;

  if (!updated || updated.length === 0) {
    throw new AppError("Pending variation approval not found.", 404);
  }

  return updated[0];
};

export const clearPendingVariationApproval = async ({
  ownerId,
  inventoryId = null,
  productVariantId = null,
  warehouseId = null,
  tx = null,
}) => {
  await ensureStockVariationApprovalTable();
  const db = tx || prisma;

  if (inventoryId) {
    await db.$executeRaw`
      DELETE FROM "StockVariationApproval"
      WHERE "ownerId" = ${ownerId}
        AND "inventoryId" = ${inventoryId}
        AND "status" = 'PENDING'
    `;
    return;
  }

  if (productVariantId) {
    if (warehouseId) {
      await db.$executeRaw`
        DELETE FROM "StockVariationApproval"
        WHERE "ownerId" = ${ownerId}
          AND "productVariantId" = ${productVariantId}
          AND "warehouseId" = ${warehouseId}
          AND "status" = 'PENDING'
      `;
    } else {
      await db.$executeRaw`
        DELETE FROM "StockVariationApproval"
        WHERE "ownerId" = ${ownerId}
          AND "productVariantId" = ${productVariantId}
          AND "status" = 'PENDING'
      `;
    }
  }
};
