import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getCuttingBalanceFabricsController } from "../controllers/cuttingBalanceFabrics.controller.js";

const router = express.Router();

router.use(verifyJWT);
router.get("/", getCuttingBalanceFabricsController);

export default router;
