import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createOutSideJobWorkDiscountDebitNote,
  deleteOutSideJobWorkDiscountDebitNote,
  getOutSideJobWorkDiscountDebitNotes,
  updateOutSideJobWorkDiscountDebitNote,
} from "../controllers/outSideJobWorkDiscountDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getOutSideJobWorkDiscountDebitNotes);
router.post("/", createOutSideJobWorkDiscountDebitNote);
router.put("/:id", updateOutSideJobWorkDiscountDebitNote);
router.delete("/:id", deleteOutSideJobWorkDiscountDebitNote);

export default router;
