import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getClientConfig,
  getClientConfiguration,
  updateClientConfig,
  updateClientConfiguration,
} from "../controllers/clientConfiguration.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getClientConfig);
router.put("/", updateClientConfig);
router.post("/", updateClientConfig);
router.patch("/", updateClientConfig);

export default router;
