import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMinNo,
  getMinMeta,
  getMaterialStockAndTakas,
  createMin,
  getMins,
  getMinById,
  updateMin,
  deleteMin,
} from "../controllers/materialIssueNote.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMinNo);
router.get("/meta", verifyJWT, getMinMeta);
router.get("/stock-takas", verifyJWT, getMaterialStockAndTakas);

router.post("/", verifyJWT, createMin);
router.get("/", verifyJWT, getMins);
router.get("/:id", verifyJWT, getMinById);
router.put("/:id", verifyJWT, updateMin);
router.delete("/:id", verifyJWT, deleteMin);

export default router;
