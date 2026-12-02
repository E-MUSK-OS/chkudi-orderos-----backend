import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getMarketplacePolicies,
  createMarketplacePolicy,
  updateMarketplacePolicy,
  deleteMarketplacePolicy,
} from "../controllers/marketplacePolicy.controller.js";

const router = Router();

router.get("/", verifyJWT, getMarketplacePolicies);
router.post("/", verifyJWT, createMarketplacePolicy);
router.put("/:id", verifyJWT, updateMarketplacePolicy);
router.delete("/:id", verifyJWT, deleteMarketplacePolicy);

export default router;
