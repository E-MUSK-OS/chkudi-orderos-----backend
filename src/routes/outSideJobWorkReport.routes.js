import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getOutSideJobWorkReport } from "../controllers/outSideJobWorkReport.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getOutSideJobWorkReport);

export default router;
