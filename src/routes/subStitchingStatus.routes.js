import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getSubStitchingStatus } from "../controllers/subStitchingStatus.controller.js";

const router = Router();

router.get("/", verifyJWT, getSubStitchingStatus);

export default router;
