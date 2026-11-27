import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getOrderDeskSummary,
  getOrderDeskLots,
  createOrderDeskLot,
  updateOrderDeskLotSelection,
  deleteOrderDeskLot,
} from "../controllers/materialOrderDesk.controller.js";

const router = express.Router();

router.get("/summary", verifyJWT, getOrderDeskSummary);
router.get("/lots", verifyJWT, getOrderDeskLots);
router.post("/lots", verifyJWT, createOrderDeskLot);
router.patch("/lots/selection", verifyJWT, updateOrderDeskLotSelection);
router.delete("/lots/:id", verifyJWT, deleteOrderDeskLot);

export default router;
