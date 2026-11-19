import { syncAmazonOrders } from "./amazonOrderSync.service.js";
import prisma from "../../../config/prisma.js";

/**
 * POST /api/v1/amazon/orders/sync
 * Triggers manual synchronization of Amazon Orders.
 */
export async function triggerOrderSyncController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, syncType = "INCREMENTAL", lookbackDays = 7 } = req.body;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId is required.",
      });
    }

    const result = await syncAmazonOrders({
      marketplaceAccountId,
      userId,
      syncType,
      lookbackDays: Number(lookbackDays) || 7,
      triggeredBy: "MANUAL",
    });

    return res.status(200).json({
      success: true,
      message: `Amazon Order Sync finished: ${result.totalCreated} created, ${result.totalUpdated} updated, ${result.totalFailed} failed.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/orders/sync-logs
 * Retrieves sync history logs for Amazon operations.
 */
export async function getAmazonSyncLogsController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, syncType, status, page = 1, limit = 20 } = req.query;

    const where = { userId };
    if (marketplaceAccountId) where.marketplaceAccountId = marketplaceAccountId;
    if (syncType) where.syncType = syncType;
    if (status) where.status = status;

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [logs, total] = await Promise.all([
      prisma.amazonSyncLog.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { startedAt: "desc" },
        include: {
          marketplaceAccount: {
            select: {
              id: true,
              sellerName: true,
              sellerCode: true,
              displayName: true,
            },
          },
        },
      }),
      prisma.amazonSyncLog.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: logs,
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

/**
 * GET /api/v1/amazon/orders
 * Returns synced Amazon orders for this user with filtering.
 */
export async function getSyncedAmazonOrdersController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, status, search, page = 1, limit = 25 } = req.query;

    const where = {
      userId,
      marketplaceAccountId: marketplaceAccountId || undefined,
      channelOrderId: { not: null },
    };

    if (status) {
      where.status = status;
    }

    if (search) {
      where.OR = [
        { orderNumber: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { trackingId: { contains: search, mode: "insensitive" } },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { purchaseDate: "desc" },
        include: {
          items: true,
          marketplaceAccount: {
            select: {
              id: true,
              sellerName: true,
              sellerCode: true,
              displayName: true,
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: orders,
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
