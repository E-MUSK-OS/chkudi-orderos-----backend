import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getMaterialPartyStockController } from "../controllers/materialPartyStock.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getMaterialPartyStockController);

export default router;
