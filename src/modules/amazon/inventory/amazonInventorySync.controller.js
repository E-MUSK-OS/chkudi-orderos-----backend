import { syncAmazonInventory } from "./amazonInventorySync.service.js";
import prisma from "../../../config/prisma.js";

/**
 * POST /api/v1/amazon/inventory/sync
 * Manually trigger Amazon inventory sync.
 */
export async function triggerInventorySyncController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId } = req.body;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId is required.",
      });
    }

    const result = await syncAmazonInventory({
      marketplaceAccountId,
      userId,
      triggeredBy: "MANUAL",
    });

    return res.status(200).json({
      success: true,
      message: `Amazon Inventory Sync finished: ${result.totalUpdated} updated, ${result.totalCreated} created, ${result.totalFailed} failed.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/inventory
 * Retrieves inventory mapped to Amazon listings.
 */
export async function getAmazonInventoryListController(req, res, next) {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 25, search } = req.query;

    const where = {
      userId,
      productVariant: {
        OR: [{ asin: { not: null } }, { product: { asin: { not: null } } }],
      },
    };

    if (search) {
      where.OR = [
        { productVariant: { variantSku: { contains: search, mode: "insensitive" } } },
        { productVariant: { asin: { contains: search, mode: "insensitive" } } },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [inventories, total] = await Promise.all([
      prisma.productInventory.findMany({
        where,
        skip,
        take: limitNum,
        include: {
          warehouse: true,
          productVariant: {
            include: {
              product: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.productInventory.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: inventories,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    next(error);
  }
}
