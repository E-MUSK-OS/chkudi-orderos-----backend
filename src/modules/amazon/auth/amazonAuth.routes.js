import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  getAmazonAuthUrlController,
  getAmazonAuthStatusController,
  disconnectAmazonAccountController,
  reconnectAmazonAccountController,
} from "./amazonAuth.controller.js";
import { forwardAmazonConsent } from "./publicPolicy.js";

const router = Router();

// Legacy login and reconnect stay disabled.
const privateOnly = (_req, res) => res.sendStatus(404);

// 1. Generate Amazon Authorization URL
router.get("/login", privateOnly, verifyJWT, getAmazonAuthUrlController);

// Public consent is validated by /connect/complete after returning to the browser.
router.get("/callback", forwardAmazonConsent);

// 3. Status of connected Amazon accounts
router.get("/status", verifyJWT, getAmazonAuthStatusController);

// 4. Disconnect Amazon account
router.post("/disconnect", verifyJWT, disconnectAmazonAccountController);

// 5. Reconnect Amazon account
router.post("/reconnect", privateOnly, verifyJWT, reconnectAmazonAccountController);

export default router;
