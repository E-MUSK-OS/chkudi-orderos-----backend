import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getMillProcessReport } from "../controllers/millProcessReport.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getMillProcessReport);

export default router;
