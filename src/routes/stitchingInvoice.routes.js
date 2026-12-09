import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createStitchingInvoice,
  deleteStitchingInvoice,
  getStitchingInvoices,
  updateStitchingInvoice,
} from "../controllers/stitchingInvoice.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getStitchingInvoices);
router.post("/", createStitchingInvoice);
router.put("/:id", updateStitchingInvoice);
router.delete("/:id", deleteStitchingInvoice);

export default router;
