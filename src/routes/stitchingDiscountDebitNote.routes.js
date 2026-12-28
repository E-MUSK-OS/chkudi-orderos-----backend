import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createStitchingDiscountDebitNote,
  deleteStitchingDiscountDebitNote,
  getStitchingDiscountDebitNotes,
  updateStitchingDiscountDebitNote,
} from "../controllers/stitchingDiscountDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getStitchingDiscountDebitNotes);
router.post("/", createStitchingDiscountDebitNote);
router.put("/:id", updateStitchingDiscountDebitNote);
router.delete("/:id", deleteStitchingDiscountDebitNote);

export default router;
