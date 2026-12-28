import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getAmazonReport,
  getRemunerationSalaryReport,
  getRemunerationSalaryRunById,
  saveRemunerationSalaryReport,
  updateRemunerationSalaryStatus,
  deleteRemunerationSalaryReport,
  getTallyExportReport,
  getProfitLossReport,
  getPurchaseAccountReport,
  getSalesAccountReport,
  getSalesStockForecastingReport,
  getProductRateReport,
  getCustomReport,
  getPlaAnalysisReport,
} from "../controllers/report.controller.js";

const router = express.Router();

router.get("/amazon", verifyJWT, getAmazonReport);
router.get("/account/remuneration-salary", verifyJWT, getRemunerationSalaryReport);
router.get("/account/remuneration-salary/:id", verifyJWT, getRemunerationSalaryRunById);
router.post("/account/remuneration-salary", verifyJWT, saveRemunerationSalaryReport);
router.patch("/account/remuneration-salary/:id/status", verifyJWT, updateRemunerationSalaryStatus);
router.delete("/account/remuneration-salary/:id", verifyJWT, deleteRemunerationSalaryReport);
router.get("/account/tally-export", verifyJWT, getTallyExportReport);
router.get("/account/profit-loss", verifyJWT, getProfitLossReport);
router.get("/account/purchase-report", verifyJWT, getPurchaseAccountReport);
router.get("/account/sales-report", verifyJWT, getSalesAccountReport);
router.get("/sales/stock-forecasting", verifyJWT, getSalesStockForecastingReport);
router.get("/sales/product-sales-rate", verifyJWT, getProductRateReport);
router.get("/custom", verifyJWT, getCustomReport);
router.get("/promotion/pla-analysis", verifyJWT, getPlaAnalysisReport);

export default router;
