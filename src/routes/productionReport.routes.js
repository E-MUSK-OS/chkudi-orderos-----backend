import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getProductionReportController,
  getProductionReportOptionsController,
} from "../controllers/productionReport.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/options", getProductionReportOptionsController);
router.get("/", getProductionReportController);

export default router;
