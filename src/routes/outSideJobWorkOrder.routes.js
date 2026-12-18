import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createOutSideJobWorkOrder,
  deleteOutSideJobWorkOrder,
  getOutSideJobWorkOrders,
  updateOutSideJobWorkOrder,
} from "../controllers/outSideJobWorkOrder.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getOutSideJobWorkOrders);
router.post("/", createOutSideJobWorkOrder);
router.put("/:id", updateOutSideJobWorkOrder);
router.delete("/:id", deleteOutSideJobWorkOrder);

export default router;
