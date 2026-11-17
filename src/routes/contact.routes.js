import { Router } from "express";
import { sendContactInquiry } from "../controllers/contact.controller.js";

const router = Router();

// Public route: no auth required so landing page visitors can send inquiries
router.post("/", sendContactInquiry);

export default router;
