import fs from "fs";
import path from "path";
import {
  saveBatchService,
  getBatchHistoryService,
  getBatchByIdService,
  getBatchFilePathService,
  deleteFlipkartBatchService,
  attachBatchFilesService,
} from "../services/flipkartBatch.service.js";
import {
  savePrintedFlipkartOrders,
  getFlipkartOrders,
  updatePackingScanStatusByAwb,
  updatePackingScanStatusById,
} from "../repositories/flipkartOrder.repository.js";
import { syncOrderStockFromDefaultWarehouse } from "../services/omnichannelInventory.service.js";
import {
  syncFlipkartDailySummaryForUserAndDate,
  getFlipkartDailySummary,
  getIstDateString,
} from "../repositories/flipkartDailySummary.repository.js";
import { syncOrderProcessTotal } from "../repositories/orderProcessTotal.repository.js";
import { getIO } from "../socket/socket.js";
import { validateAndSyncFlipkartAwbToVms } from "../services/crossModuleSync.service.js";

/**
 * Save newly processed Flipkart batch
 * POST /api/flipkart-orders/batches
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
 * GET /api/flipkart-orders/batches/history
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
 * GET /api/flipkart-orders/batches/:id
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
 * GET /api/flipkart-orders/batches/:id/files/:fileType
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

    const resolvedPath = path.resolve(filePath);
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({
        success: false,
        message: `Requested file "${fileType}" not found on server.`,
      });
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
    const stream = fs.createReadStream(resolvedPath);
    stream.on("error", (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });
    return stream.pipe(res);
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a specific batch and its associated printed orders
 * DELETE /api/flipkart-orders/batches/:id
 */
export const deleteBatchController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const result = await deleteFlipkartBatchService(userId, id);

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
 * POST /api/flipkart-orders/batches/:id/files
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
 * Bulk upsert / save printed orders into FlipkartOrders table
 * POST /api/flipkart-orders/save-printed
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

    const batchStart = Date.now();
    const result = await savePrintedFlipkartOrders(userId, orders, batchId);

    if (Array.isArray(result?.orders) && result.orders.length > 0) {
      const newlyCreatedItems = result.orders
        .filter((o) => {
          const created = o.createdAt ? new Date(o.createdAt).getTime() : 0;
          const updated = o.updatedAt ? new Date(o.updatedAt).getTime() : 0;
          return created >= batchStart - 2000 && Math.abs(updated - created) < 2000;
        })
        .map((o) => ({
          sku: o.sku,
          fsn: o.fsn,
          quantity: Math.max(1, Number(o.quantity) || 1),
        }))
        .filter((i) => i.sku || i.fsn);

      if (newlyCreatedItems.length > 0) {
        await syncOrderStockFromDefaultWarehouse({
          userId,
          items: newlyCreatedItems,
          mode: "DEDUCT",
        });
      }
    }

    try {
      const todayStr = getIstDateString();
      await syncFlipkartDailySummaryForUserAndDate(userId, todayStr);
      await syncOrderProcessTotal(userId, todayStr);
      const summary = await getFlipkartDailySummary(userId, todayStr);
      getIO().to(`user:${userId}`).emit("flipkartDailySummaryUpdated", summary);
      getIO().to(`user:${userId}`).emit("orderProcessSummaryUpdated", { userId, date: todayStr });
      getIO().to(`user:${userId}`).emit("flipkartOrderPrinted", {
        userId,
        batchId,
        count: result.count,
        orders: result.orders,
      });
    } catch (e) {
      console.warn("Failed to sync flipkart daily summary on print:", e);
    }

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
 * GET /api/flipkart-orders
 */
export const getFlipkartOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await getFlipkartOrders(userId, req.query);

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
 * PATCH /api/flipkart-orders/scan/:awb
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
        .emit("flipkartOrderStatusUpdated", {
          userId,
          id: updated.id,
          awb: updated.awb,
          orderId: updated.orderId,
          packingScanStatus: updated.packingScanStatus,
          order: updated,
        });
      console.log(
        `📡 [Socket] Emitted flipkartOrderStatusUpdated to user:${userId} (AWB: ${updated.awb}, status: ${updated.packingScanStatus})`
      );
    } catch (e) {
      console.warn("Failed to emit flipkartOrderStatusUpdated socket event:", e);
    }

    try {
      const orderDateStr = updated.createdAt
        ? getIstDateString(updated.createdAt)
        : getIstDateString();
      await syncFlipkartDailySummaryForUserAndDate(userId, orderDateStr);
      await syncOrderProcessTotal(userId, orderDateStr);
      const summary = await getFlipkartDailySummary(userId, orderDateStr);
      getIO().to(`user:${userId}`).emit("flipkartDailySummaryUpdated", summary);
      getIO().to(`user:${userId}`).emit("orderProcessSummaryUpdated", { userId, date: orderDateStr });
    } catch (e) {
      console.warn("Failed to sync flipkart daily summary on scan:", e);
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
 * PATCH /api/flipkart-orders/:id/status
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
        .emit("flipkartOrderStatusUpdated", {
          userId,
          id: updated.id,
          awb: updated.awb,
          orderId: updated.orderId,
          packingScanStatus: updated.packingScanStatus,
          order: updated,
        });
      console.log(
        `📡 [Socket] Emitted flipkartOrderStatusUpdated to user:${userId} (ID: ${updated.id}, status: ${updated.packingScanStatus})`
      );
    } catch (e) {
      console.warn("Failed to emit flipkartOrderStatusUpdated socket event:", e);
    }

    try {
      const orderDateStr = updated.createdAt
        ? getIstDateString(updated.createdAt)
        : getIstDateString();
      await syncFlipkartDailySummaryForUserAndDate(userId, orderDateStr);
      await syncOrderProcessTotal(userId, orderDateStr);
      const summary = await getFlipkartDailySummary(userId, orderDateStr);
      getIO().to(`user:${userId}`).emit("flipkartDailySummaryUpdated", summary);
      getIO().to(`user:${userId}`).emit("orderProcessSummaryUpdated", { userId, date: orderDateStr });
    } catch (e) {
      console.warn("Failed to sync flipkart daily summary on scan by ID:", e);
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
