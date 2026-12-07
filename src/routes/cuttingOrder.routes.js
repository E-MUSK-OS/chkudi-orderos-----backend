import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getCuttingOrders,
  createCuttingOrder,
  updateCuttingOrder,
  deleteCuttingOrder,
} from "../controllers/cuttingOrder.controller.js";

const router = Router();

router.get("/", verifyJWT, getCuttingOrders);
router.post("/", verifyJWT, createCuttingOrder);
router.put("/:id", verifyJWT, updateCuttingOrder);
router.delete("/:id", verifyJWT, deleteCuttingOrder);

export default router;
