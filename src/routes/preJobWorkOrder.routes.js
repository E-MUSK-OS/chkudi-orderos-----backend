import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreJobWorkOrder,
  deletePreJobWorkOrder,
  getPreJobWorkOrders,
  updatePreJobWorkOrder,
} from "../controllers/preJobWorkOrder.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreJobWorkOrders);
router.post("/", createPreJobWorkOrder);
router.put("/:id", updatePreJobWorkOrder);
router.delete("/:id", deletePreJobWorkOrder);

export default router;
