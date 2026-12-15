import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  getAmazonAuthUrlController,
  handleAmazonOAuthCallbackController,
  getAmazonAuthStatusController,
  disconnectAmazonAccountController,
  reconnectAmazonAccountController,
} from "./amazonAuth.controller.js";

const router = Router();

// Keep public OAuth code dormant in this private application.
const privateOnly = (_req, res) => res.sendStatus(404);

// 1. Generate Amazon Authorization URL
router.get("/login", privateOnly, verifyJWT, getAmazonAuthUrlController);

// 2. OAuth Callback from Amazon (Public endpoint; validated via HMAC state token)
router.get("/callback", privateOnly, handleAmazonOAuthCallbackController);

// 3. Status of connected Amazon accounts
router.get("/status", verifyJWT, getAmazonAuthStatusController);

// 4. Disconnect Amazon account
router.post("/disconnect", verifyJWT, disconnectAmazonAccountController);

// 5. Reconnect Amazon account
router.post("/reconnect", privateOnly, verifyJWT, reconnectAmazonAccountController);

export default router;
