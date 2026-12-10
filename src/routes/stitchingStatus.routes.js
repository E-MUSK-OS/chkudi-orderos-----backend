import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getStitchingStatus } from "../controllers/stitchingStatus.controller.js";

const router = Router();

router.get("/", verifyJWT, getStitchingStatus);

export default router;
