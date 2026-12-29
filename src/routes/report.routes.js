import express from "express";
import multer from "multer";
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
  getReturnSummaryReport,
  getReturnAnalysisReport,
  exportReturnAnalysisExcel,
  exportReturnSummaryExcel,
  downloadReturnClaimTemplate,
  uploadReturnClaimTemplate,
  getPurchaseAnalysis,
  exportPurchaseAnalysisExcel,
  exportReceivedChallansExcel,
  getProductMappingDetails,
  exportProductMappingDetailsExcel,
  updateProductMappingDetail,
  deleteProductMappingDetail,
} from "../controllers/report.controller.js";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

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
router.get("/return/summary", verifyJWT, getReturnSummaryReport);
router.get("/return/analysis", verifyJWT, getReturnAnalysisReport);
router.get("/return/analysis/export", verifyJWT, exportReturnAnalysisExcel);
router.get("/return/summary/export", verifyJWT, exportReturnSummaryExcel);
router.get("/return/claim-template", verifyJWT, downloadReturnClaimTemplate);
router.post("/return/claim-template", verifyJWT, upload.single("file"), uploadReturnClaimTemplate);
router.get("/purchase/analysis", verifyJWT, getPurchaseAnalysis);
router.get("/purchase/analysis/export", verifyJWT, exportPurchaseAnalysisExcel);
router.get("/purchase/received-challans/export", verifyJWT, exportReceivedChallansExcel);
router.get("/purchase/product-mapping", verifyJWT, getProductMappingDetails);
router.get("/purchase/product-mapping/export", verifyJWT, exportProductMappingDetailsExcel);
router.patch("/purchase/product-mapping/:id", verifyJWT, updateProductMappingDetail);
router.delete("/purchase/product-mapping/:id", verifyJWT, deleteProductMappingDetail);

export default router;
