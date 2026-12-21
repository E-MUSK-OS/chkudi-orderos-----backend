import prisma from "../../../config/prisma.js";
import { getSpApiCatalogItem, searchSpApiCatalogItems } from "./spApiProducts.service.js";
import { amazonLogger } from "../common/logger.js";
import { getIO } from "../../../socket/socket.js";
import { MARKETPLACE_IDS } from "../common/constants.js";
import { loadCategoryHsnLookup, resolveCategoryHsn } from "./categoryHsn.js";

/**
 * Synchronizes and enriches products with Amazon Catalog & Listings data.
 */
export async function syncAmazonProducts({
  marketplaceAccountId,
  userId,
  asins = [],
  triggeredBy = "AUTOMATIC",
}) {
  const startedAt = new Date();
  amazonLogger.info(`Starting Amazon Product Sync for account ${marketplaceAccountId}`);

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

  // Determine ASINs to sync: if explicit list given, use it; otherwise find variants with ASINs or recent orders
  let targetAsins = asins;
  if (!targetAsins || targetAsins.length === 0) {
    const variantsWithAsin = await prisma.productVariant.findMany({
      where: {
        product: { userId },
        asin: { not: null },
      },
      select: { asin: true },
      take: 50,
    });
    targetAsins = variantsWithAsin.map((v) => v.asin).filter(Boolean);
  }

  // Also include ASINs from recent Amazon order items that are unlinked
  if (targetAsins.length === 0) {
    const unlinkedOrderItems = await prisma.orderItem.findMany({
      where: {
        order: { userId, marketplaceAccountId },
        asin: { not: null },
        productVariantId: null,
      },
      select: { asin: true },
      take: 50,
    });
    targetAsins = [...new Set(unlinkedOrderItems.map((i) => i.asin).filter(Boolean))];
  }

  const syncLog = await prisma.amazonSyncLog.create({
    data: {
      userId,
      marketplaceAccountId,
      syncType: "PRODUCTS",
      status: "STARTED",
      startedAt,
      triggeredBy,
      details: { marketplaceIds, targetAsinCount: targetAsins.length },
    },
  });

  let totalProcessed = 0;
  let totalCreated = 0;
  let totalUpdated = 0;
  let totalFailed = 0;

  try {
    const hsnLookup = await loadCategoryHsnLookup(prisma, userId, ["Amazon Marketplace"]);
    for (const asin of targetAsins) {
      totalProcessed++;
      try {
        const catalogItem = await getSpApiCatalogItem({
          marketplaceAccountId,
          asin,
          marketplaceIds,
        });

        const summary = catalogItem.summaries?.[0] || {};
        const title = summary.itemName || `Amazon Product (${asin})`;
        const brand = summary.brand || "Amazon Brand";
        const imageUrl = catalogItem.images?.[0]?.images?.[0]?.link || null;
        const rawCategory = summary.productType || catalogItem.productTypes?.[0]?.productType || "";
        const category = rawCategory ? rawCategory.replaceAll("_", " ").trim() : "Amazon Marketplace";
        const resolvedHsn = resolveCategoryHsn(category, hsnLookup);

        // Check if Product exists with this ASIN
        let product = await prisma.product.findFirst({
          where: {
            userId,
            OR: [{ asin }, { masterSku: asin }],
          },
        });

        if (product) {
          // Update product title and image if empty
          await prisma.product.update({
            where: { id: product.id },
            data: {
              productName: product.productName || title,
              brand: product.brand || brand,
              imageUrl: product.imageUrl || imageUrl,
              hsnCode: product.hsnCode || resolveCategoryHsn(product.category || category, hsnLookup) || undefined,
              asin,
            },
          });
          totalUpdated++;
        } else {
          // Create product and primary variant
          product = await prisma.product.create({
            data: {
              userId,
              productName: title,
              masterSku: asin,
              asin,
              brand,
              category,
              hsnCode: resolvedHsn,
              imageUrl,
              variants: {
                create: {
                  variantSku: asin,
                  asin,
                  imageUrl,
                },
              },
            },
            include: { variants: true },
          });
          totalCreated++;
        }

        // Link unlinked order items with this variant
        const primaryVariant = await prisma.productVariant.findFirst({
          where: { productId: product.id },
        });

        if (primaryVariant) {
          await prisma.orderItem.updateMany({
            where: {
              asin,
              productVariantId: null,
              order: { userId },
            },
            data: {
              productVariantId: primaryVariant.id,
            },
          });
        }
      } catch (itemErr) {
        totalFailed++;
        amazonLogger.warn(`Failed to enrich product with ASIN ${asin}`, { error: itemErr.message });
      }
    }

    const completedAt = new Date();

    await prisma.marketplaceConnection.update({
      where: { marketplaceAccountId },
      data: {
        lastProductSyncAt: completedAt,
        lastSyncAt: completedAt,
        lastError: null,
      },
    });

    await prisma.amazonSyncLog.update({
      where: { id: syncLog.id },
      data: {
        status: totalFailed > 0 ? (totalCreated + totalUpdated > 0 ? "PARTIAL" : "FAILED") : "SUCCESS",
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
          syncType: "PRODUCTS",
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
    amazonLogger.error("Amazon Product Sync failed", { marketplaceAccountId, error: error.message });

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
