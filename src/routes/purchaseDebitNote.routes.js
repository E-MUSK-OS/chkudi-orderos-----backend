import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextPurchaseDebitNoteNo,
  createPurchaseDebitNote,
  getAllPurchaseDebitNotes,
  getPurchaseDebitNoteById,
  updatePurchaseDebitNote,
  deletePurchaseDebitNote,
  exportPurchaseDebitNotes,
} from "../controllers/purchaseDebitNote.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/next-no", getNextPurchaseDebitNoteNo);
router.get("/export", exportPurchaseDebitNotes);

router.route("/")
  .get(getAllPurchaseDebitNotes)
  .post(createPurchaseDebitNote);

router.route("/:id")
  .get(getPurchaseDebitNoteById)
  .put(updatePurchaseDebitNote)
  .delete(deletePurchaseDebitNote);

export default router;
