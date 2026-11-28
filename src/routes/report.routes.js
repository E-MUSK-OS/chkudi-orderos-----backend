import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getAmazonReport,
  getRemunerationSalaryReport,
  getTallyExportReport,
  getProfitLossReport,
  getPurchaseAccountReport,
  getSalesAccountReport,
} from "../controllers/report.controller.js";

const router = express.Router();

router.get("/amazon", verifyJWT, getAmazonReport);
router.get("/account/remuneration-salary", verifyJWT, getRemunerationSalaryReport);
router.get("/account/tally-export", verifyJWT, getTallyExportReport);
router.get("/account/profit-loss", verifyJWT, getProfitLossReport);
router.get("/account/purchase-report", verifyJWT, getPurchaseAccountReport);
router.get("/account/sales-report", verifyJWT, getSalesAccountReport);

export default router;
