import {
  savePrintedOrdersService,
  getAmazonOrdersService,
  updatePackingScanStatusService,
  updateWrongPackService,
  getDailySummaryService,
  getDashboardAnalyticsService,
} from "../services/amazonOrder.service.js";

/**
 * Save printed Amazon orders
 * POST /api/v1/amazon-orders/save-printed
 */
export const savePrintedOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { orders, batchId } = req.body;

    if (!orders || !Array.isArray(orders)) {
      return res.status(400).json({
        success: false,
        message: "Orders array is required",
      });
    }

    const result = await savePrintedOrdersService(userId, orders, batchId, req.actualUserId || userId);

    res.status(201).json({
      success: true,
      message: `Successfully saved ${result.count} printed Amazon order(s).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Amazon orders (with search, pagination, and packingScanStatus filter)
 * GET /api/v1/amazon-orders
 */
export const getAmazonOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { search, packingScanStatus, date, page, limit, batchId } = req.query;

    const result = await getAmazonOrdersService({
      userId,
      search,
      packingScanStatus,
      date,
      page,
      limit,
      batchId,
    });

    res.status(200).json({
      success: true,
      data: result.orders,
      total: result.total,
      summary: result.summary,
      page: result.page,
      totalPages: result.totalPages,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update packing scan status by AWB / tracking number
 * PATCH /api/v1/amazon-orders/scan/:awb
 */
export const updatePackingScanStatusByAwbController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { awb } = req.params;
    const { status = "SCANNED" } = req.body;

    const updated = await updatePackingScanStatusService({
      userId,
      staffId: req.actualUserId || userId,
      awb,
      status,
    });

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: `Invalid Amazon AWB tracking barcode "${awb}". Only valid AWB tracking barcodes can be scanned.`,
      });
    }

    if (updated.alreadyScanned) {
      return res.status(400).json({
        success: false,
        message: `Order is already scanned.`,
        data: updated.order,
      });
    }

    res.status(200).json({
      success: true,
      message: `Order status updated to ${status}.`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update packing scan status by record ID
 * PATCH /api/v1/amazon-orders/:id/status
 */
export const updatePackingScanStatusByIdController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { status = "SCANNED" } = req.body;

    const updated = await updatePackingScanStatusService({
      userId,
      staffId: req.actualUserId || userId,
      id,
      status,
    });

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: `Amazon order not found.`,
      });
    }

    res.status(200).json({
      success: true,
      message: `Order status updated to ${status}.`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get permanent daily order summary by date
 * GET /api/v1/amazon-orders/summary?date=YYYY-MM-DD
 */
export const getDailySummaryController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { date, channel = "all" } = req.query;

    const summary = await getDailySummaryService(userId, date, channel);

    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get dashboard analytics: batch-wise progress, hourly velocity, top SKUs
 * GET /api/v1/amazon-orders/dashboard-analytics?date=YYYY-MM-DD&channel=all
 */
export const getDashboardAnalyticsController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { date, channel = "all" } = req.query;

    const analytics = await getDashboardAnalyticsService(userId, date, channel);

    res.status(200).json({
      success: true,
      data: analytics,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update wrongPack flag for an Amazon order
 * PATCH /api/v1/amazon-orders/wrong-pack
 */
export const updateWrongPackController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id, orderId, awb, wrongPack, batchId } = req.body || {};

    if (typeof wrongPack !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "wrongPack boolean is required",
      });
    }

    if (!id && !orderId && !awb) {
      return res.status(400).json({
        success: false,
        message: "At least one identifier (id, orderId, or awb) is required",
      });
    }

    const data = await updateWrongPackService({
      userId,
      id,
      orderId,
      awb,
      wrongPack,
      batchId,
    });

    res.status(200).json({
      success: true,
      message: "Wrong pack status updated successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

