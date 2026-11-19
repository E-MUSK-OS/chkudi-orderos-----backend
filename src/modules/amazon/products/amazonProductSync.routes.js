import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  triggerProductSyncController,
  getAmazonProductsListController,
} from "./amazonProductSync.controller.js";

const router = Router();

router.use(verifyJWT);

// Trigger manual product sync
router.post("/sync", triggerProductSyncController);

// Get Amazon products list
router.get("/", getAmazonProductsListController);

export default router;
