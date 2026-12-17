import {
  createPreJobWorkDebitNoteRepo,
  deletePreJobWorkDebitNoteRepo,
  getPreJobWorkDebitNotesRepo,
  updatePreJobWorkDebitNoteRepo,
} from "../repositories/preJobWorkDebitNote.repository.js";

export const getPreJobWorkDebitNotesService = (userId) =>
  getPreJobWorkDebitNotesRepo(userId);
export const createPreJobWorkDebitNoteService = (userId, payload) =>
  createPreJobWorkDebitNoteRepo(userId, payload);
export const updatePreJobWorkDebitNoteService = (userId, id, payload) =>
  updatePreJobWorkDebitNoteRepo(userId, id, payload);
export const deletePreJobWorkDebitNoteService = (userId, id) =>
  deletePreJobWorkDebitNoteRepo(userId, id);
