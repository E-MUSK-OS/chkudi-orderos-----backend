import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getDepartmentStatusController,
  getLotCuttingDetailController,
  getLotPlanningController,
  getLotStageDetailController,
  notifyPlanningUserController,
  toggleLotPlanningCompleteController,
} from "../controllers/departmentStatus.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getDepartmentStatusController);
router.get("/planning/:lotNo", getLotPlanningController);
router.patch("/planning/:lotNo/complete", toggleLotPlanningCompleteController);
router.post("/planning/:lotNo/notify", notifyPlanningUserController);
router.get("/cutting/:lotNo", getLotCuttingDetailController);
router.get("/stage/:department/:lotNo", getLotStageDetailController);

export default router;
