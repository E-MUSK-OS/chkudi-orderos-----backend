import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getFinishingStatus } from "../controllers/finishingStatus.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getFinishingStatus);

export default router;
