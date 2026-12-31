import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getBarcodeListController,
  scanBundleBarcodeController,
  updateBarcodePrintStatusController,
} from "../controllers/barcodeList.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getBarcodeListController);
router.post("/scan", scanBundleBarcodeController);
router.patch("/print-status", updateBarcodePrintStatusController);

export default router;
