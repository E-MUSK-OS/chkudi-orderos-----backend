import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreFinishingInvoice,
  deletePreFinishingInvoice,
  getPreFinishingInvoices,
  updatePreFinishingInvoice,
} from "../controllers/preFinishingInvoice.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getPreFinishingInvoices);
router.post("/", createPreFinishingInvoice);
router.put("/:id", updatePreFinishingInvoice);
router.delete("/:id", deletePreFinishingInvoice);

export default router;
