import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMaterialPurchaseChallanNo,
  createMaterialPurchaseChallan,
  getMaterialPurchaseChallans,
  getMaterialPurchaseChallanById,
  getSupplierPendingMaterialOrders,
  getSupplierPartySkus,
  updateMaterialPurchaseChallan,
  deleteMaterialPurchaseChallan,
  exportMaterialPurchaseChallansExcel,
} from "../controllers/materialPurchaseChallan.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMaterialPurchaseChallanNo);
router.get("/export/excel", verifyJWT, exportMaterialPurchaseChallansExcel);
router.get("/pending-orders/:supplierId", verifyJWT, getSupplierPendingMaterialOrders);
router.get("/party-skus/:supplierId", verifyJWT, getSupplierPartySkus);

router.post("/", verifyJWT, createMaterialPurchaseChallan);
router.get("/", verifyJWT, getMaterialPurchaseChallans);
router.get("/:id", verifyJWT, getMaterialPurchaseChallanById);
router.put("/:id", verifyJWT, updateMaterialPurchaseChallan);
router.delete("/:id", verifyJWT, deleteMaterialPurchaseChallan);

export default router;
