import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getPreJobWorkReport } from "../controllers/preJobWorkReport.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getPreJobWorkReport);

export default router;
