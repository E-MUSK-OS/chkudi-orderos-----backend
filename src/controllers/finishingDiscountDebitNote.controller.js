import {
  createFinishingDiscountDebitNoteService,
  deleteFinishingDiscountDebitNoteService,
  getFinishingDiscountDebitNotesService,
  updateFinishingDiscountDebitNoteService,
} from "../services/finishingDiscountDebitNote.service.js";

export const getFinishingDiscountDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getFinishingDiscountDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createFinishingDiscountDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateFinishingDiscountDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteFinishingDiscountDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
