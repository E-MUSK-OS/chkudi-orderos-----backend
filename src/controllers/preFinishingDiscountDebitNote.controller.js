import {
  createPreFinishingDiscountDebitNoteService,
  deletePreFinishingDiscountDebitNoteService,
  getPreFinishingDiscountDebitNotesService,
  updatePreFinishingDiscountDebitNoteService,
} from "../services/preFinishingDiscountDebitNote.service.js";

export const getPreFinishingDiscountDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreFinishingDiscountDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreFinishingDiscountDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreFinishingDiscountDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreFinishingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreFinishingDiscountDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
