import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  createSalesChallan,
  getAllSalesChallans,
  getSalesChallanById,
  updateSalesChallan,
  deleteSalesChallan,
  getNextChallanNo,
  searchProductSkus,
  getPartyPendingOrders,
  downloadChallansExcel,
  downloadSkuWiseExcel,
  downloadBlankFormatExcel,
  importSalesChallansFromExcel,
} from "../controllers/salesChallan.controller.js";

const router = express.Router();

router.post("/import-excel", verifyJWT, excelUpload.single("file"), importSalesChallansFromExcel);

router.get("/next-no", verifyJWT, getNextChallanNo);
router.get("/search-skus", verifyJWT, searchProductSkus);
router.get("/pending-orders", verifyJWT, getPartyPendingOrders);
router.get("/parties/:partyId/pending-orders", verifyJWT, getPartyPendingOrders);
router.get("/export/challans", verifyJWT, downloadChallansExcel);
router.get("/export/sku-wise", verifyJWT, downloadSkuWiseExcel);
router.get("/export/blank-format", verifyJWT, downloadBlankFormatExcel);

router.post("/", verifyJWT, createSalesChallan);
router.get("/", verifyJWT, getAllSalesChallans);
router.get("/:id", verifyJWT, getSalesChallanById);
router.put("/:id", verifyJWT, updateSalesChallan);
router.delete("/:id", verifyJWT, deleteSalesChallan);

export default router;
