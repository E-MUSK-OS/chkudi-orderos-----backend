import {
  createFinishingDiscountDebitNoteRepo,
  deleteFinishingDiscountDebitNoteRepo,
  getFinishingDiscountDebitNotesRepo,
  updateFinishingDiscountDebitNoteRepo,
} from "../repositories/finishingDiscountDebitNote.repository.js";

export const getFinishingDiscountDebitNotesService = (userId) =>
  getFinishingDiscountDebitNotesRepo(userId);

export const createFinishingDiscountDebitNoteService = (userId, payload) =>
  createFinishingDiscountDebitNoteRepo(userId, payload);

export const updateFinishingDiscountDebitNoteService = (userId, id, payload) =>
  updateFinishingDiscountDebitNoteRepo(userId, id, payload);

export const deleteFinishingDiscountDebitNoteService = (userId, id) =>
  deleteFinishingDiscountDebitNoteRepo(userId, id);
