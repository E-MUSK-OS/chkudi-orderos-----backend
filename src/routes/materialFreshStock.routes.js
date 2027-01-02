import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getMaterialFreshStockController,
  syncMaterialFreshStockController,
  getMaterialRollDetailsController,
  getMaterialPlanningController,
} from "../controllers/materialFreshStock.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getMaterialFreshStockController);
router.get("/roll-details", getMaterialRollDetailsController);
router.get("/planning", getMaterialPlanningController);
router.post("/sync", syncMaterialFreshStockController);

export default router;
