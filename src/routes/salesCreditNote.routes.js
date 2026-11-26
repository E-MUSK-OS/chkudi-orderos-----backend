import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextSalesCreditNoteNo,
  createSalesCreditNote,
  getAllSalesCreditNotes,
  getSalesCreditNoteById,
  updateSalesCreditNote,
  deleteSalesCreditNote,
  exportSalesCreditNotes,
} from "../controllers/salesCreditNote.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/next-no", getNextSalesCreditNoteNo);
router.get("/export", exportSalesCreditNotes);

router.route("/")
  .get(getAllSalesCreditNotes)
  .post(createSalesCreditNote);

router.route("/:id")
  .get(getSalesCreditNoteById)
  .put(updateSalesCreditNote)
  .delete(deleteSalesCreditNote);

export default router;
