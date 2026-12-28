import {
  createPreStitchingDiscountDebitNoteRepo,
  deletePreStitchingDiscountDebitNoteRepo,
  getPreStitchingDiscountDebitNotesRepo,
  updatePreStitchingDiscountDebitNoteRepo,
} from "../repositories/preStitchingDiscountDebitNote.repository.js";

export const getPreStitchingDiscountDebitNotesService = (userId) =>
  getPreStitchingDiscountDebitNotesRepo(userId);

export const createPreStitchingDiscountDebitNoteService = (userId, payload) =>
  createPreStitchingDiscountDebitNoteRepo(userId, payload);

export const updatePreStitchingDiscountDebitNoteService = (
  userId,
  id,
  payload
) => updatePreStitchingDiscountDebitNoteRepo(userId, id, payload);

export const deletePreStitchingDiscountDebitNoteService = (userId, id) =>
  deletePreStitchingDiscountDebitNoteRepo(userId, id);
