import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreJobWorkDebitNote,
  deletePreJobWorkDebitNote,
  getPreJobWorkDebitNotes,
  updatePreJobWorkDebitNote,
} from "../controllers/preJobWorkDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreJobWorkDebitNotes);
router.post("/", createPreJobWorkDebitNote);
router.put("/:id", updatePreJobWorkDebitNote);
router.delete("/:id", deletePreJobWorkDebitNote);

export default router;
