import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getStockTransferOrders,
  createStockTransferOrder,
  updateStockTransferOrder,
  deleteStockTransferOrder,
} from "../controllers/stockTransferOrder.controller.js";

const router = Router();

router.get("/", verifyJWT, getStockTransferOrders);
router.post("/", verifyJWT, createStockTransferOrder);
router.put("/:id", verifyJWT, updateStockTransferOrder);
router.delete("/:id", verifyJWT, deleteStockTransferOrder);

export default router;
