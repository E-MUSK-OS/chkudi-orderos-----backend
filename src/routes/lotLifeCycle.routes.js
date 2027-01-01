import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getLotLifeCycleController,
  getLotLifeCycleOptionsController,
} from "../controllers/lotLifeCycle.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/options", getLotLifeCycleOptionsController);
router.get("/:lotNo", getLotLifeCycleController);

export default router;
