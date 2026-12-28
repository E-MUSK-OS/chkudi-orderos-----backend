import {
  createOutSideJobWorkDiscountDebitNoteService,
  deleteOutSideJobWorkDiscountDebitNoteService,
  getOutSideJobWorkDiscountDebitNotesService,
  updateOutSideJobWorkDiscountDebitNoteService,
} from "../services/outSideJobWorkDiscountDebitNote.service.js";

export const getOutSideJobWorkDiscountDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getOutSideJobWorkDiscountDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createOutSideJobWorkDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createOutSideJobWorkDiscountDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateOutSideJobWorkDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateOutSideJobWorkDiscountDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteOutSideJobWorkDiscountDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteOutSideJobWorkDiscountDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
