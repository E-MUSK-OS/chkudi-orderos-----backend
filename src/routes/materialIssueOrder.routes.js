import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getMaterialIssueOrders,
  createMaterialIssueOrder,
  updateMaterialIssueOrder,
  deleteMaterialIssueOrder,
} from "../controllers/materialIssueOrder.controller.js";

const router = Router();

router.get("/", verifyJWT, getMaterialIssueOrders);
router.post("/", verifyJWT, createMaterialIssueOrder);
router.put("/:id", verifyJWT, updateMaterialIssueOrder);
router.delete("/:id", verifyJWT, deleteMaterialIssueOrder);

export default router;
