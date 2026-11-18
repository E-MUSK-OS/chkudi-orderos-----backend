import { syncAmazonProducts } from "./amazonProductSync.service.js";
import prisma from "../../../config/prisma.js";

/**
 * POST /api/v1/amazon/products/sync
 * Manually trigger product sync with Amazon catalog.
 */
export async function triggerProductSyncController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, asins = [] } = req.body;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId is required.",
      });
    }

    const result = await syncAmazonProducts({
      marketplaceAccountId,
      userId,
      asins,
      triggeredBy: "MANUAL",
    });

    return res.status(200).json({
      success: true,
      message: `Amazon Product Sync finished: ${result.totalCreated} created, ${result.totalUpdated} updated, ${result.totalFailed} failed.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/products
 * Retrieves products associated with Amazon ASINs.
 */
export async function getAmazonProductsListController(req, res, next) {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 25, search } = req.query;

    const where = {
      userId,
      asin: { not: null },
    };

    if (search) {
      where.OR = [
        { productName: { contains: search, mode: "insensitive" } },
        { masterSku: { contains: search, mode: "insensitive" } },
        { asin: { contains: search, mode: "insensitive" } },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: limitNum,
        include: {
          variants: true,
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.product.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: products,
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
