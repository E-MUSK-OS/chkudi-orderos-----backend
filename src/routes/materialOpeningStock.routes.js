import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getOpeningStocks,
  saveOpeningStock,
  updateOpeningStock,
  deleteOpeningStock,
} from "../controllers/materialOpeningStock.controller.js";

const router = express.Router();

router.get("/", verifyJWT, getOpeningStocks);
router.post("/", verifyJWT, saveOpeningStock);
router.put("/:id", verifyJWT, updateOpeningStock);
router.delete("/:id", verifyJWT, deleteOpeningStock);

export default router;
