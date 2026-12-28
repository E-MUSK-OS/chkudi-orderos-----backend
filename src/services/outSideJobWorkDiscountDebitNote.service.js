import {
  createOutSideJobWorkDiscountDebitNoteRepo,
  deleteOutSideJobWorkDiscountDebitNoteRepo,
  getOutSideJobWorkDiscountDebitNotesRepo,
  updateOutSideJobWorkDiscountDebitNoteRepo,
} from "../repositories/outSideJobWorkDiscountDebitNote.repository.js";

export const getOutSideJobWorkDiscountDebitNotesService = (userId) =>
  getOutSideJobWorkDiscountDebitNotesRepo(userId);

export const createOutSideJobWorkDiscountDebitNoteService = (userId, payload) =>
  createOutSideJobWorkDiscountDebitNoteRepo(userId, payload);

export const updateOutSideJobWorkDiscountDebitNoteService = (
  userId,
  id,
  payload
) => updateOutSideJobWorkDiscountDebitNoteRepo(userId, id, payload);

export const deleteOutSideJobWorkDiscountDebitNoteService = (userId, id) =>
  deleteOutSideJobWorkDiscountDebitNoteRepo(userId, id);
