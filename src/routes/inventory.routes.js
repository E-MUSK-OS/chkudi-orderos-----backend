import { Router } from "express";

import { verifyJWT } from "../middleware/auth.middleware.js";
import { requireAnyPermission, requirePermission } from "../middleware/permission.middleware.js";

import {
  getInventories,
  getCountCatalog,
  getCountStock,
  getInventoryById,
  updateInventory,
  adjustInventory,
  deleteInventory,
  exportInventory,
  importInventory,
  uploadCurrentStock,
  getActiveCountSession,
  startCountSession,
  recordCountSessionVariant,
  completeCountSession,
  getCountSessionsReport,
  deleteCountSession,
  getStockVariationThreshold,
  updateStockVariationThreshold,
  getVariationApprovals,
  approveVariationApproval,
  rejectVariationApproval,
} from "../controllers/inventory.controller.js";
import excelUpload from "../middleware/excelUpload.middleware.js";

const router = Router();
const countingAccess = action => requireAnyPermission([
  ["settings/update-inventory", action],
  ["products/inventory", action],
]);

router.get("/count-catalog", verifyJWT, countingAccess("read"), getCountCatalog);
router.get("/count-stock", verifyJWT, countingAccess("read"), getCountStock);

// ==================================================================================
// ============================== INVENTORY ROUTES ==================================
// ==================================================================================

// Get All Inventories
router.get("/", verifyJWT, requirePermission("products/inventory", "read"), getInventories);

// Export Inventory Excel
router.get("/export", verifyJWT, requirePermission("products/inventory", "read"), exportInventory);

router.post("/import", verifyJWT, requirePermission("products/inventory", "create"), excelUpload.single("file"), importInventory);

router.post("/upload-current-stock", verifyJWT, countingAccess("update"), excelUpload.single("file"), uploadCurrentStock);

// Stock Count Session Timing & Admin Report
router.get("/count-sessions/active", verifyJWT, countingAccess("read"), getActiveCountSession);
router.post("/count-sessions/start", verifyJWT, countingAccess("update"), startCountSession);
router.post("/count-sessions/:sessionId/record", verifyJWT, countingAccess("update"), recordCountSessionVariant);
router.post("/count-sessions/:sessionId/complete", verifyJWT, countingAccess("update"), completeCountSession);
router.get("/count-sessions/report", verifyJWT, requirePermission("products/inventory", "read"), getCountSessionsReport);
router.delete("/count-sessions/:sessionId", verifyJWT, requirePermission("products/inventory", "delete"), deleteCountSession);

// Global Stock Variation Threshold (Admin / SuperAdmin)
router.get("/variation-threshold", verifyJWT, countingAccess("read"), getStockVariationThreshold);
router.patch("/variation-threshold", verifyJWT, countingAccess("update"), updateStockVariationThreshold);

// Stock Variation Approvals (Admin / SuperAdmin)
router.get("/variation-approvals", verifyJWT, countingAccess("read"), getVariationApprovals);
router.post("/variation-approvals/:approvalId/approve", verifyJWT, countingAccess("update"), approveVariationApproval);
router.post("/variation-approvals/:approvalId/reject", verifyJWT, countingAccess("update"), rejectVariationApproval);

// Get Inventory By Id
router.get("/:id", verifyJWT, requirePermission("products/inventory", "read"), getInventoryById);

// Update Inventory Settings
router.patch("/:id", verifyJWT, requirePermission("products/inventory", "update"), updateInventory);

// Adjust Inventory Stock
router.patch("/:id/adjust", verifyJWT, countingAccess("update"), adjustInventory);

// Delete Inventory
router.delete("/:id", verifyJWT, requirePermission("products/inventory", "delete"), deleteInventory);

export default router;
