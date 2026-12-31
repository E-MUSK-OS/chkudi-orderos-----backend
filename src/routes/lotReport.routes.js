import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getLotReportController } from "../controllers/lotReport.controller.js";

const router = express.Router();

router.use(verifyJWT);
router.get("/", getLotReportController);

export default router;
