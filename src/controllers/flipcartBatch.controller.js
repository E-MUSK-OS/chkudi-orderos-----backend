import {
  saveBatchService,
  getBatchHistoryService,
  getBatchByIdService,
  getBatchFilePathService,
  deleteFlipcartBatchService,
  attachBatchFilesService,
} from "../services/flipcartBatch.service.js";
import {
  savePrintedFlipcartOrders,
  getFlipcartOrders,
  updatePackingScanStatusByAwb,
  updatePackingScanStatusById,
} from "../repositories/flipcartOrder.repository.js";
import { getIO } from "../socket/socket.js";
import { validateAndSyncFlipcartAwbToVms } from "../services/crossModuleSync.service.js";

/**
 * Save newly processed Flipkart batch
 * POST /api/flipcart-orders/batches
 */
export const saveBatchController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    let { summary, results, batchNumber, batchDate, files } = req.body;

    if (typeof summary === "string") {
      try {
        summary = JSON.parse(summary);
      } catch (e) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid summary JSON format" });
      }
    }

    if (typeof results === "string") {
      try {
        results = JSON.parse(results);
      } catch (e) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid results JSON format" });
      }
    }

    if (typeof files === "string") {
      try {
        files = JSON.parse(files);
      } catch (e) {
        // ignore
      }
    }

    const host = req.get("host");
    const protocol = req.protocol || "http";
    const baseUrl = process.env.BACKEND_URL || `${protocol}://${host}`;

    const batch = await saveBatchService({
      userId,
      summary,
      results,
      uploadedFiles: req.files,
      base64Files: files,
      batchNumber,
      batchDate,
      baseUrl,
      batchId: req.batchId,
    });

    res.status(201).json({
      success: true,
      message: "Flipkart batch saved to 7-day history database successfully.",
      data: batch,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get active Flipkart batches for the last 7 days
 * GET /api/flipcart-orders/batches/history
 */
export const getBatchHistoryController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { days = 7 } = req.query;

    const batches = await getBatchHistoryService(userId, Number(days));

    res.status(200).json({
      success: true,
      data: batches,
      count: batches.length,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get full batch details by ID
 * GET /api/flipcart-orders/batches/:id
 */
export const getBatchByIdController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const batch = await getBatchByIdService(userId, id);

    res.status(200).json({
      success: true,
      data: batch,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Stream/Download a specific batch PDF file
 * GET /api/flipcart-orders/batches/:id/files/:fileType
 */
export const serveBatchFileController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id, fileType } = req.params;

    const { filePath, fileName } = await getBatchFilePathService(
      userId,
      id,
      fileType
    );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
    return res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a specific batch and its associated printed orders
 * DELETE /api/flipcart-orders/batches/:id
 */
export const deleteBatchController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const result = await deleteFlipcartBatchService(userId, id);

    res.status(200).json({
      success: true,
      message: "Flipkart batch and associated orders deleted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Attach or update files for an existing batch
 * POST /api/flipcart-orders/batches/:id/files
 */
export const attachBatchFilesController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const host = req.get("host");
    const protocol = req.protocol || "http";
    const baseUrl = process.env.BACKEND_URL || `${protocol}://${host}`;

    const updated = await attachBatchFilesService({
      userId,
      batchId: id,
      uploadedFiles: req.files,
      baseUrl,
    });

    res.status(200).json({
      success: true,
      message: "Files attached to Flipkart batch successfully.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk upsert / save printed orders into FlipcartOrders table
 * POST /api/flipcart-orders/save-printed
 */
export const savePrintedOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { orders, batchId } = req.body;

    if (!Array.isArray(orders) || orders.length === 0) {
      return res.status(400).json({
        success: false,
        message: "orders must be a non-empty array",
      });
    }

    const result = await savePrintedFlipcartOrders(userId, orders, batchId);

    res.status(200).json({
      success: true,
      message: `Successfully saved/updated ${result.count} printed Flipkart order(s).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List orders with search, filter, pagination
 * GET /api/flipcart-orders
 */
export const getFlipcartOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await getFlipcartOrders(userId, req.query);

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
 * Update packing scan status by Flipkart AWB tracking barcode
 * PATCH /api/flipcart-orders/scan/:awb
 */
export const updatePackingScanStatusByAwbController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { awb } = req.params;
    const { status = "SCANNED" } = req.body;

    const updated = await updatePackingScanStatusByAwb(userId, awb, status);

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: `Invalid Flipkart AWB tracking barcode "${awb}". Only valid AWB tracking barcodes can be scanned.`,
      });
    }

    if (updated.isOrderId) {
      return res.status(400).json({
        success: false,
        message: `Order ID "${updated.orderId}" scanned. Please scan the Flipkart AWB tracking barcode on the shipping label instead.`,
      });
    }

    if (updated.alreadyScanned) {
      return res.status(400).json({
        success: false,
        message: `Flipkart order is already scanned.`,
        data: updated.order,
      });
    }

    if (updated.noVms) {
      return res.status(400).json({
        success: false,
        noVms: true,
        message: updated.message || `No VMS found for this AWB ID.`,
      });
    }

    try {
      getIO()
        .to(`user:${userId}`)
        .emit("flipcartOrderStatusUpdated", {
          userId,
          id: updated.id,
          awb: updated.awb,
          orderId: updated.orderId,
          packingScanStatus: updated.packingScanStatus,
          order: updated,
        });
      console.log(
        `📡 [Socket] Emitted flipcartOrderStatusUpdated to user:${userId} (AWB: ${updated.awb}, status: ${updated.packingScanStatus})`
      );
    } catch (e) {
      console.warn("Failed to emit flipcartOrderStatusUpdated socket event:", e);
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
 * PATCH /api/flipcart-orders/:id/status
 */
export const updatePackingScanStatusByIdController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { status = "SCANNED" } = req.body;

    const updated = await updatePackingScanStatusById(userId, id, status);

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: `Flipkart order not found.`,
      });
    }

    if (updated.alreadyScanned) {
      return res.status(400).json({
        success: false,
        message: `Flipkart order is already scanned.`,
        data: updated.order,
      });
    }

    if (updated.noVms) {
      return res.status(400).json({
        success: false,
        noVms: true,
        message: updated.message || `No VMS found for this AWB ID.`,
      });
    }

    try {
      getIO()
        .to(`user:${userId}`)
        .emit("flipcartOrderStatusUpdated", {
          userId,
          id: updated.id,
          awb: updated.awb,
          orderId: updated.orderId,
          packingScanStatus: updated.packingScanStatus,
          order: updated,
        });
      console.log(
        `📡 [Socket] Emitted flipcartOrderStatusUpdated to user:${userId} (ID: ${updated.id}, status: ${updated.packingScanStatus})`
      );
    } catch (e) {
      console.warn("Failed to emit flipcartOrderStatusUpdated socket event:", e);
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
