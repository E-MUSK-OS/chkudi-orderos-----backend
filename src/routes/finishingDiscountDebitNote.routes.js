import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createFinishingDiscountDebitNote,
  deleteFinishingDiscountDebitNote,
  getFinishingDiscountDebitNotes,
  updateFinishingDiscountDebitNote,
} from "../controllers/finishingDiscountDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getFinishingDiscountDebitNotes);
router.post("/", createFinishingDiscountDebitNote);
router.put("/:id", updateFinishingDiscountDebitNote);
router.delete("/:id", deleteFinishingDiscountDebitNote);

export default router;
