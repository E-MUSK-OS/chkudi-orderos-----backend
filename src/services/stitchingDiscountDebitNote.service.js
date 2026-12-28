import {
  createStitchingDiscountDebitNoteRepo,
  deleteStitchingDiscountDebitNoteRepo,
  getStitchingDiscountDebitNotesRepo,
  updateStitchingDiscountDebitNoteRepo,
} from "../repositories/stitchingDiscountDebitNote.repository.js";

export const getStitchingDiscountDebitNotesService = (userId) =>
  getStitchingDiscountDebitNotesRepo(userId);

export const createStitchingDiscountDebitNoteService = (userId, payload) =>
  createStitchingDiscountDebitNoteRepo(userId, payload);

export const updateStitchingDiscountDebitNoteService = (userId, id, payload) =>
  updateStitchingDiscountDebitNoteRepo(userId, id, payload);

export const deleteStitchingDiscountDebitNoteService = (userId, id) =>
  deleteStitchingDiscountDebitNoteRepo(userId, id);
