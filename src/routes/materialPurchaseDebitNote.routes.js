import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMaterialPurchaseDebitNoteNo,
  createMaterialPurchaseDebitNote,
  getMaterialPurchaseDebitNotes,
  getMaterialPurchaseDebitNoteById,
  getSupplierMaterialInvoicesForDn,
  updateMaterialPurchaseDebitNote,
  deleteMaterialPurchaseDebitNote,
  exportMaterialPurchaseDebitNotesExcel,
} from "../controllers/materialPurchaseDebitNote.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMaterialPurchaseDebitNoteNo);
router.get("/export/excel", verifyJWT, exportMaterialPurchaseDebitNotesExcel);
router.get("/supplier-invoices/:supplierId", verifyJWT, getSupplierMaterialInvoicesForDn);

router.post("/", verifyJWT, createMaterialPurchaseDebitNote);
router.get("/", verifyJWT, getMaterialPurchaseDebitNotes);
router.get("/:id", verifyJWT, getMaterialPurchaseDebitNoteById);
router.put("/:id", verifyJWT, updateMaterialPurchaseDebitNote);
router.delete("/:id", verifyJWT, deleteMaterialPurchaseDebitNote);

export default router;
