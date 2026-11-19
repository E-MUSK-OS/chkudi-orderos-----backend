import prisma from "../../../config/prisma.js";
import { getSpApiFbaInventorySummaries } from "./spApiInventory.service.js";
import { amazonLogger } from "../common/logger.js";
import { getIO } from "../../../socket/socket.js";
import { MARKETPLACE_IDS } from "../common/constants.js";

/**
 * Synchronizes Amazon Inventory for a given seller account.
 */
export async function syncAmazonInventory({
  marketplaceAccountId,
  userId,
  triggeredBy = "AUTOMATIC",
}) {
  const startedAt = new Date();
  amazonLogger.info(`Starting Amazon Inventory Sync for account ${marketplaceAccountId}`);

  const account = await prisma.marketplaceAccount.findFirst({
    where: { id: marketplaceAccountId, userId },
    include: {
      connection: true,
      sellerMarketplaces: { where: { isParticipating: true } },
    },
  });

  if (!account || !account.connection) {
    throw new Error("Marketplace account or connection not found.");
  }

  let marketplaceIds = account.sellerMarketplaces.map((m) => m.marketplaceId);
  if (marketplaceIds.length === 0) {
    marketplaceIds = [account.connection.defaultMarketplaceId || MARKETPLACE_IDS.IN.id];
  }

  // Find or create default warehouse for user
  let warehouse = await prisma.warehouse.findFirst({
    where: { userId, isDefault: true },
  });

  if (!warehouse) {
    warehouse = await prisma.warehouse.findFirst({
      where: { userId, isActive: true },
    });
  }

  if (!warehouse) {
    // Auto-create an Amazon FBA Warehouse if none exists
    warehouse = await prisma.warehouse.create({
      data: {
        userId,
        warehouseName: "Amazon FBA Fulfillment Center",
        warehouseCode: `FBA-${account.sellerCode.slice(0, 8)}`,
        isDefault: true,
        isActive: true,
      },
    });
  }

  const syncLog = await prisma.amazonSyncLog.create({
    data: {
      userId,
      marketplaceAccountId,
      syncType: "INVENTORY",
      status: "STARTED",
      startedAt,
      triggeredBy,
      details: { marketplaceIds, warehouseId: warehouse.id },
    },
  });

  let totalProcessed = 0;
  let totalUpdated = 0;
  let totalCreated = 0;
  let totalFailed = 0;
  let nextToken = null;
  let pageCount = 0;
  const maxPages = 10;

  try {
    do {
      pageCount++;
      const result = await getSpApiFbaInventorySummaries({
        marketplaceAccountId,
        marketplaceIds,
        nextToken,
      });

      const summaries = result.inventorySummaries || [];
      nextToken = result.nextToken;

      for (const item of summaries) {
        totalProcessed++;
        try {
          const sellerSku = item.sellerSku;
          const asin = item.asin;
          const fulfillableQty = Number(item.inventoryDetails?.fulfillableQuantity) || 0;
          const reservedQty = Number(item.inventoryDetails?.reservedQuantity?.totalReservedQuantity) || 0;
          const unfulfillableQty = Number(item.inventoryDetails?.unfulfillableQuantity?.totalUnfulfillableQuantity) || 0;
          const inboundQty =
            (Number(item.inventoryDetails?.inboundWorkingQuantity) || 0) +
            (Number(item.inventoryDetails?.inboundShippedQuantity) || 0) +
            (Number(item.inventoryDetails?.inboundReceivingQuantity) || 0);

          // Find matching ProductVariant
          let variant = await prisma.productVariant.findFirst({
            where: {
              variantSku: sellerSku,
              product: { userId },
            },
          });

          if (!variant && asin) {
            variant = await prisma.productVariant.findFirst({
              where: {
                asin,
                product: { userId },
              },
            });
          }

          if (variant) {
            // Upsert ProductInventory
            const existingInventory = await prisma.productInventory.findUnique({
              where: {
                productVariantId_warehouseId: {
                  productVariantId: variant.id,
                  warehouseId: warehouse.id,
                },
              },
            });

            if (existingInventory) {
              await prisma.productInventory.update({
                where: { id: existingInventory.id },
                data: {
                  availableStock: fulfillableQty,
                  reservedStock: reservedQty,
                  damagedStock: unfulfillableQty,
                  incomingStock: inboundQty,
                },
              });
              totalUpdated++;
            } else {
              await prisma.productInventory.create({
                data: {
                  userId,
                  productVariantId: variant.id,
                  warehouseId: warehouse.id,
                  availableStock: fulfillableQty,
                  reservedStock: reservedQty,
                  damagedStock: unfulfillableQty,
                  incomingStock: inboundQty,
                },
              });
              totalCreated++;
            }
          }
        } catch (itemErr) {
          totalFailed++;
          amazonLogger.warn(`Failed to sync inventory item ${item.sellerSku}`, { error: itemErr.message });
        }
      }
    } while (nextToken && pageCount < maxPages);

    const completedAt = new Date();

    await prisma.marketplaceConnection.update({
      where: { marketplaceAccountId },
      data: {
        lastInventorySyncAt: completedAt,
        lastSyncAt: completedAt,
        lastError: null,
      },
    });

    await prisma.amazonSyncLog.update({
      where: { id: syncLog.id },
      data: {
        status: totalFailed > 0 ? (totalUpdated + totalCreated > 0 ? "PARTIAL" : "FAILED") : "SUCCESS",
        completedAt,
        itemsProcessed: totalProcessed,
        itemsCreated: totalCreated,
        itemsUpdated: totalUpdated,
        itemsFailed: totalFailed,
      },
    });

    try {
      getIO()
        .to(`user:${userId}`)
        .emit("amazonSyncCompleted", {
          syncType: "INVENTORY",
          marketplaceAccountId,
          totalProcessed,
          totalCreated,
          totalUpdated,
          totalFailed,
          completedAt,
        });
    } catch (e) {}

    return {
      success: true,
      totalProcessed,
      totalCreated,
      totalUpdated,
      totalFailed,
    };
  } catch (error) {
    amazonLogger.error("Amazon Inventory Sync failed", { marketplaceAccountId, error: error.message });

    await prisma.amazonSyncLog.update({
      where: { id: syncLog.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: error.message,
        itemsProcessed: totalProcessed,
        itemsCreated: totalCreated,
        itemsUpdated: totalUpdated,
        itemsFailed: totalFailed,
      },
    });

    throw error;
  }
}
