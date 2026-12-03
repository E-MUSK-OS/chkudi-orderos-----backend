import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getProductionTargets,
  createProductionTarget,
  updateProductionTarget,
  deleteProductionTarget,
} from "../controllers/productionTarget.controller.js";

const router = Router();

router.get("/", verifyJWT, getProductionTargets);
router.post("/", verifyJWT, createProductionTarget);
router.put("/:id", verifyJWT, updateProductionTarget);
router.delete("/:id", verifyJWT, deleteProductionTarget);

export default router;
