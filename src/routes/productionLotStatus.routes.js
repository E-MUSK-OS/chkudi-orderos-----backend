import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getProductionLotDetail,
  getProductionLotList,
} from "../controllers/productionLotStatus.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getProductionLotList);
router.get("/:lotNo", getProductionLotDetail);

export default router;
