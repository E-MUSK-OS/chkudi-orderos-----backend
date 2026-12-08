import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getPreStitchingStatus,
  updatePreStitchingLotStatus,
} from "../controllers/preStitchingStatus.controller.js";

const router = Router();

router.get("/", verifyJWT, getPreStitchingStatus);
router.patch("/:lotNo/status", verifyJWT, updatePreStitchingLotStatus);

export default router;
