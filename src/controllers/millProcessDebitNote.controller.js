import {
  createMillProcessDebitNoteService,
  deleteMillProcessDebitNoteService,
  getMillProcessDebitNotesService,
  updateMillProcessDebitNoteService,
} from "../services/millProcessDebitNote.service.js";

const getUserId = (req) => req.user?.ownerId || req.user?.id;

export const getMillProcessDebitNotes = async (req, res) => {
  try {
    const data = await getMillProcessDebitNotesService(getUserId(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to load Mill Process Debit Notes." });
  }
};

export const createMillProcessDebitNote = async (req, res) => {
  try {
    const data = await createMillProcessDebitNoteService(getUserId(req), req.body);
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to create Mill Process Debit Note." });
  }
};

export const updateMillProcessDebitNote = async (req, res) => {
  try {
    const data = await updateMillProcessDebitNoteService(
      getUserId(req),
      req.params.id,
      req.body
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to update Mill Process Debit Note." });
  }
};

export const deleteMillProcessDebitNote = async (req, res) => {
  try {
    const data = await deleteMillProcessDebitNoteService(getUserId(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to delete Mill Process Debit Note." });
  }
};
