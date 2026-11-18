import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  triggerOrderSyncController,
  getAmazonSyncLogsController,
  getSyncedAmazonOrdersController,
} from "./amazonOrderSync.controller.js";

const router = Router();

router.use(verifyJWT);

// Trigger manual order sync
router.post("/sync", triggerOrderSyncController);

// Get sync history logs
router.get("/sync-logs", getAmazonSyncLogsController);

// Get synced Amazon orders
router.get("/", getSyncedAmazonOrdersController);

export default router;
