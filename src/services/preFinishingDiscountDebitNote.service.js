import {
  createPreFinishingDiscountDebitNoteRepo,
  deletePreFinishingDiscountDebitNoteRepo,
  getPreFinishingDiscountDebitNotesRepo,
  updatePreFinishingDiscountDebitNoteRepo,
} from "../repositories/preFinishingDiscountDebitNote.repository.js";

export const getPreFinishingDiscountDebitNotesService = (userId) =>
  getPreFinishingDiscountDebitNotesRepo(userId);

export const createPreFinishingDiscountDebitNoteService = (userId, payload) =>
  createPreFinishingDiscountDebitNoteRepo(userId, payload);

export const updatePreFinishingDiscountDebitNoteService = (
  userId,
  id,
  payload
) => updatePreFinishingDiscountDebitNoteRepo(userId, id, payload);

export const deletePreFinishingDiscountDebitNoteService = (userId, id) =>
  deletePreFinishingDiscountDebitNoteRepo(userId, id);
