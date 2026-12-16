import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createMillProcessDebitNote,
  deleteMillProcessDebitNote,
  getMillProcessDebitNotes,
  updateMillProcessDebitNote,
} from "../controllers/millProcessDebitNote.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getMillProcessDebitNotes);
router.post("/", createMillProcessDebitNote);
router.put("/:id", updateMillProcessDebitNote);
router.delete("/:id", deleteMillProcessDebitNote);

export default router;
