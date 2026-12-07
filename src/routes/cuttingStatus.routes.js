import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getCuttingStatus,
  updateCuttingLotStatus,
} from "../controllers/cuttingStatus.controller.js";

const router = Router();

router.get("/", verifyJWT, getCuttingStatus);
router.patch("/:lotNo/status", verifyJWT, updateCuttingLotStatus);

export default router;
