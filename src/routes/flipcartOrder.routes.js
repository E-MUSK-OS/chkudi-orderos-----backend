import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  saveBatchController,
  getBatchHistoryController,
  getBatchByIdController,
  serveBatchFileController,
  deleteBatchController,
  attachBatchFilesController,
  savePrintedOrdersController,
  getFlipcartOrdersController,
  updatePackingScanStatusByAwbController,
  updatePackingScanStatusByIdController,
} from "../controllers/flipcartBatch.controller.js";
import { uploadFlipcartBatchFiles } from "../middleware/flipcartBatch.middleware.js";
import { requirePermission, requireAnyPermission } from "../middleware/permission.middleware.js";

const router = Router();

router.use(verifyJWT);

// ==========================================
// 7-Day History & Processed Batches Routes
// ==========================================

// Save a processed batch with initial documents (summary, results, files)
router.post(
  "/batches",
  requirePermission("order-process/flipkart/order-process", "create"),
  uploadFlipcartBatchFiles,
  saveBatchController
);

// Attach additional documents to an existing batch
router.post(
  "/batches/:id/files",
  requirePermission("order-process/flipkart/order-process", "create"),
  uploadFlipcartBatchFiles,
  attachBatchFilesController
);

// Get 7-day history list of batches
router.get(
  "/batches/history",
  requirePermission("order-process/flipkart/order-process", "read"),
  getBatchHistoryController
);

// Get full details of a specific batch (summary, results, file URLs)
router.get(
  "/batches/:id",
  requirePermission("order-process/flipkart/order-process", "read"),
  getBatchByIdController
);

// Stream / download a specific batch PDF file
router.get(
  "/batches/:id/files/:fileType",
  requirePermission("order-process/flipkart/order-process", "read"),
  serveBatchFileController
);

// Delete a specific batch and its printed orders
router.delete(
  "/batches/:id",
  requirePermission("order-process/flipkart/order-process", "delete"),
  deleteBatchController
);

// ==========================================
// Printed Orders & Scanning Routes
// ==========================================

// Save printed orders
router.post(
  "/save-printed",
  requirePermission("order-process/flipkart/order-process", "create"),
  savePrintedOrdersController
);

// List orders with search, filter, pagination
router.get(
  "/",
  requireAnyPermission([
    ["order-process/flipkart/order-process", "read"],
    ["order-process/flipkart/awb-scan", "read"],
  ]),
  getFlipcartOrdersController
);

// Update packing scan status by Flipkart AWB tracking barcode
router.patch(
  "/scan/:awb",
  requirePermission("order-process/flipkart/awb-scan", "update"),
  updatePackingScanStatusByAwbController
);

// Update packing scan status by ID
router.patch(
  "/:id/status",
  requirePermission("order-process/flipkart/awb-scan", "update"),
  updatePackingScanStatusByIdController
);

export default router;
