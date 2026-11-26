import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextPurchaseOrderNo,
  createPurchaseOrder,
  getPurchaseOrders,
  getPurchaseOrderById,
  updatePurchaseOrder,
  deletePurchaseOrder,
  exportPurchaseOrdersExcel,
} from "../controllers/purchaseOrder.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextPurchaseOrderNo);
router.get("/export/excel", verifyJWT, exportPurchaseOrdersExcel);

router.post("/", verifyJWT, createPurchaseOrder);
router.get("/", verifyJWT, getPurchaseOrders);
router.get("/:id", verifyJWT, getPurchaseOrderById);
router.put("/:id", verifyJWT, updatePurchaseOrder);
router.delete("/:id", verifyJWT, deletePurchaseOrder);

export default router;
