import {
  createPreStitchingDiscountDebitNoteService,
  deletePreStitchingDiscountDebitNoteService,
  getPreStitchingDiscountDebitNotesService,
  updatePreStitchingDiscountDebitNoteService,
} from "../services/preStitchingDiscountDebitNote.service.js";

export const getPreStitchingDiscountDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreStitchingDiscountDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreStitchingDiscountDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreStitchingDiscountDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreStitchingDiscountDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
