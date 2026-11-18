import { Router } from "express";
import { handleAmazonWebhookController } from "./amazonNotifications.controller.js";

const router = Router();

// Public Amazon / SNS webhook endpoint
router.post("/webhook", handleAmazonWebhookController);

export default router;
