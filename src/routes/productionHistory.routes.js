import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getProductionHistoryController } from "../controllers/productionHistory.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getProductionHistoryController);

export default router;
