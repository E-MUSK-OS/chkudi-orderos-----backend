import {
  createPreJobWorkDebitNoteService,
  deletePreJobWorkDebitNoteService,
  getPreJobWorkDebitNotesService,
  updatePreJobWorkDebitNoteService,
} from "../services/preJobWorkDebitNote.service.js";

export const getPreJobWorkDebitNotes = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreJobWorkDebitNotesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreJobWorkDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreJobWorkDebitNoteService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreJobWorkDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreJobWorkDebitNoteService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreJobWorkDebitNote = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreJobWorkDebitNoteService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
