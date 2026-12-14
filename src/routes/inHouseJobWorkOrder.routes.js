import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createInHouseJobWorkOrder,
  deleteInHouseJobWorkOrder,
  getInHouseJobWorkOrders,
  updateInHouseJobWorkOrder,
} from "../controllers/inHouseJobWorkOrder.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getInHouseJobWorkOrders);
router.post("/", createInHouseJobWorkOrder);
router.put("/:id", updateInHouseJobWorkOrder);
router.delete("/:id", deleteInHouseJobWorkOrder);

export default router;
