import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  importFlipcartFromExcel,
  getFlipcartImports,
  createFlipcartImport,
  updateFlipcartImport,
  deleteFlipcartImport,
  clearFlipcartImports,
  resolveSkusController,
} from "../controllers/flipcartImport.controller.js";

const router = express.Router();

router.post(
  "/import-excel",
  verifyJWT,
  excelUpload.single("file"),
  importFlipcartFromExcel
);

router.post("/resolve-skus", verifyJWT, resolveSkusController);
router.post("/", verifyJWT, createFlipcartImport);
router.get("/", verifyJWT, getFlipcartImports);
router.put("/:id", verifyJWT, updateFlipcartImport);
router.delete("/clear-all", verifyJWT, clearFlipcartImports);
router.delete("/:id", verifyJWT, deleteFlipcartImport);

export default router;
