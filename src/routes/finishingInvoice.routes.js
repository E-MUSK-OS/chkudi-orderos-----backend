import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createFinishingInvoice,
  deleteFinishingInvoice,
  getFinishingInvoices,
  updateFinishingInvoice,
} from "../controllers/finishingInvoice.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getFinishingInvoices);
router.post("/", createFinishingInvoice);
router.put("/:id", updateFinishingInvoice);
router.delete("/:id", deleteFinishingInvoice);

export default router;
