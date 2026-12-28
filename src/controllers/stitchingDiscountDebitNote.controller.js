import {
  createStitchingDiscountDebitNoteService,
  deleteStitchingDiscountDebitNoteService,
  getStitchingDiscountDebitNotesService,
  updateStitchingDiscountDebitNoteService,
} from "../services/stitchingDiscountDebitNote.service.js";

export const getStitchingDiscountDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getStitchingDiscountDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createStitchingDiscountDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateStitchingDiscountDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteStitchingDiscountDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
