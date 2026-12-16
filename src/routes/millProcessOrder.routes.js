import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createMillProcessOrder,
  deleteMillProcessOrder,
  getMillProcessOrders,
  updateMillProcessOrder,
} from "../controllers/millProcessOrder.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getMillProcessOrders);
router.post("/", createMillProcessOrder);
router.put("/:id", updateMillProcessOrder);
router.delete("/:id", deleteMillProcessOrder);

export default router;
