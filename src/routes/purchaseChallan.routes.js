import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  createPurchaseChallan,
  getAllPurchaseChallans,
  getPurchaseChallanById,
  updatePurchaseChallan,
  deletePurchaseChallan,
  getNextPurchaseChallanNo,
  searchProductSkus,
  getSupplierPendingOrders,
  downloadChallansExcel,
  downloadSkuWiseExcel,
  downloadBlankFormatExcel,
  importPurchaseChallansFromExcel,
} from "../controllers/purchaseChallan.controller.js";

const router = express.Router();

router.post("/import-excel", verifyJWT, excelUpload.single("file"), importPurchaseChallansFromExcel);

router.get("/next-no", verifyJWT, getNextPurchaseChallanNo);
router.get("/search-skus", verifyJWT, searchProductSkus);
router.get("/pending-orders", verifyJWT, getSupplierPendingOrders);
router.get("/suppliers/:supplierId/pending-orders", verifyJWT, getSupplierPendingOrders);
router.get("/export/challans", verifyJWT, downloadChallansExcel);
router.get("/export/sku-wise", verifyJWT, downloadSkuWiseExcel);
router.get("/export/blank-format", verifyJWT, downloadBlankFormatExcel);

router.post("/", verifyJWT, createPurchaseChallan);
router.get("/", verifyJWT, getAllPurchaseChallans);
router.get("/:id", verifyJWT, getPurchaseChallanById);
router.put("/:id", verifyJWT, updatePurchaseChallan);
router.delete("/:id", verifyJWT, deletePurchaseChallan);

export default router;
