import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getPreFinishingStatus } from "../controllers/preFinishingStatus.controller.js";

const router = Router();
router.get("/", verifyJWT, getPreFinishingStatus);
export default router;
