import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMaterialPurchaseInvoiceNo,
  createMaterialPurchaseInvoice,
  getMaterialPurchaseInvoices,
  getMaterialPurchaseInvoiceById,
  getSupplierPendingMaterialChallans,
  updateMaterialPurchaseInvoice,
  deleteMaterialPurchaseInvoice,
  exportMaterialPurchaseInvoicesExcel,
} from "../controllers/materialPurchaseInvoice.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMaterialPurchaseInvoiceNo);
router.get("/export/excel", verifyJWT, exportMaterialPurchaseInvoicesExcel);
router.get("/pending-challans/:supplierId", verifyJWT, getSupplierPendingMaterialChallans);

router.post("/", verifyJWT, createMaterialPurchaseInvoice);
router.get("/", verifyJWT, getMaterialPurchaseInvoices);
router.get("/:id", verifyJWT, getMaterialPurchaseInvoiceById);
router.put("/:id", verifyJWT, updateMaterialPurchaseInvoice);
router.delete("/:id", verifyJWT, deleteMaterialPurchaseInvoice);

export default router;
