import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  triggerInventorySyncController,
  getAmazonInventoryListController,
} from "./amazonInventorySync.controller.js";

const router = Router();

router.use(verifyJWT);

// Trigger manual inventory sync
router.post("/sync", triggerInventorySyncController);

// Get Amazon-mapped inventory list
router.get("/", getAmazonInventoryListController);

export default router;
