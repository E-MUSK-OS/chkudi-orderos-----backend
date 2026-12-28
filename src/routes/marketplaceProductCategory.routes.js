import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getMarketplaceProductCategories,
  createMarketplaceProductCategory,
  updateMarketplaceProductCategory,
  deleteMarketplaceProductCategory,
} from "../controllers/marketplaceProductCategory.controller.js";

const router = Router();

router.get("/", verifyJWT, getMarketplaceProductCategories);
router.post("/", verifyJWT, createMarketplaceProductCategory);
router.put("/:id", verifyJWT, updateMarketplaceProductCategory);
router.delete("/:id", verifyJWT, deleteMarketplaceProductCategory);

export default router;
