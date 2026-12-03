import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextQcNo,
  getQcMeta,
  getPendingQcs,
  getCompletedQcs,
  getQcById,
  createQc,
  createBatchQc,
  updateQc,
  deleteQc,
} from "../controllers/qualityCheck.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextQcNo);
router.get("/meta", verifyJWT, getQcMeta);
router.get("/pending", verifyJWT, getPendingQcs);
router.get("/completed", verifyJWT, getCompletedQcs);
router.post("/batch", verifyJWT, createBatchQc);

router.post("/", verifyJWT, createQc);
router.get("/:id", verifyJWT, getQcById);
router.put("/:id", verifyJWT, updateQc);
router.delete("/:id", verifyJWT, deleteQc);

export default router;
