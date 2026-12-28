import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreStitchingDiscountDebitNote,
  deletePreStitchingDiscountDebitNote,
  getPreStitchingDiscountDebitNotes,
  updatePreStitchingDiscountDebitNote,
} from "../controllers/preStitchingDiscountDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreStitchingDiscountDebitNotes);
router.post("/", createPreStitchingDiscountDebitNote);
router.put("/:id", updatePreStitchingDiscountDebitNote);
router.delete("/:id", deletePreStitchingDiscountDebitNote);

export default router;
