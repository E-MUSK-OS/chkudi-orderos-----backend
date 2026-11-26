import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMaterialPurchaseOrderNo,
  createMaterialPurchaseOrder,
  getMaterialPurchaseOrders,
  getMaterialPurchaseOrderById,
  updateMaterialPurchaseOrder,
  deleteMaterialPurchaseOrder,
  exportMaterialPurchaseOrdersExcel,
} from "../controllers/materialPurchaseOrder.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMaterialPurchaseOrderNo);
router.get("/export/excel", verifyJWT, exportMaterialPurchaseOrdersExcel);

router.post("/", verifyJWT, createMaterialPurchaseOrder);
router.get("/", verifyJWT, getMaterialPurchaseOrders);
router.get("/:id", verifyJWT, getMaterialPurchaseOrderById);
router.put("/:id", verifyJWT, updateMaterialPurchaseOrder);
router.delete("/:id", verifyJWT, deleteMaterialPurchaseOrder);

export default router;
