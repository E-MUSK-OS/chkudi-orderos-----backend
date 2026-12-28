import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreFinishingDiscountDebitNote,
  deletePreFinishingDiscountDebitNote,
  getPreFinishingDiscountDebitNotes,
  updatePreFinishingDiscountDebitNote,
} from "../controllers/preFinishingDiscountDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreFinishingDiscountDebitNotes);
router.post("/", createPreFinishingDiscountDebitNote);
router.put("/:id", updatePreFinishingDiscountDebitNote);
router.delete("/:id", deletePreFinishingDiscountDebitNote);

export default router;
