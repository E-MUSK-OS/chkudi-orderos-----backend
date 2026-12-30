import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getCostReportOptionsController,
  getLotWiseCostReportController,
  getSkuWiseCostReportController,
  getSetSkuWiseCostReportController,
} from "../controllers/productionCostReport.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/options", getCostReportOptionsController);
router.get("/lot-wise", getLotWiseCostReportController);
router.get("/sku-wise", getSkuWiseCostReportController);
router.get("/set-sku-wise", getSetSkuWiseCostReportController);

export default router;
