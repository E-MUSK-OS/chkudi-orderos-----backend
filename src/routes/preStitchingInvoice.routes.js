import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreStitchingInvoice,
  deletePreStitchingInvoice,
  getPreStitchingInvoices,
  updatePreStitchingInvoice,
} from "../controllers/preStitchingInvoice.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getPreStitchingInvoices);
router.post("/", createPreStitchingInvoice);
router.put("/:id", updatePreStitchingInvoice);
router.delete("/:id", deletePreStitchingInvoice);

export default router;
