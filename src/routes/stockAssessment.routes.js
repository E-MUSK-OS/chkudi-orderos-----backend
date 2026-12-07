import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  listStockAssessments,
  listStockAssessmentParties,
  listPartyMaterialsForAssessment,
  createStockAssessments,
  updateStockAssessment,
  updateStockAssessmentStatus,
  deleteStockAssessment,
} from "../controllers/stockAssessment.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/", listStockAssessments);
router.get("/parties", listStockAssessmentParties);
router.get("/party-materials", listPartyMaterialsForAssessment);
router.post("/", createStockAssessments);
router.put("/:id", updateStockAssessment);
router.patch("/:id/status", updateStockAssessmentStatus);
router.delete("/:id", deleteStockAssessment);

export default router;
