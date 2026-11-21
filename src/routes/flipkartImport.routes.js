import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  importFlipkartFromExcel,
  getFlipkartImports,
  createFlipkartImport,
  updateFlipkartImport,
  deleteFlipkartImport,
  clearFlipkartImports,
  resolveSkusController,
} from "../controllers/flipkartImport.controller.js";

const router = express.Router();

router.post(
  "/import-excel",
  verifyJWT,
  excelUpload.single("file"),
  importFlipkartFromExcel
);

router.post("/resolve-skus", verifyJWT, resolveSkusController);
router.post("/", verifyJWT, createFlipkartImport);
router.get("/", verifyJWT, getFlipkartImports);
router.put("/:id", verifyJWT, updateFlipkartImport);
router.delete("/clear-all", verifyJWT, clearFlipkartImports);
router.delete("/:id", verifyJWT, deleteFlipkartImport);

export default router;
