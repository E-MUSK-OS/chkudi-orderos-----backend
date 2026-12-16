import {
  createMillProcessDebitNoteRepo,
  deleteMillProcessDebitNoteRepo,
  getMillProcessDebitNotesRepo,
  updateMillProcessDebitNoteRepo,
} from "../repositories/millProcessDebitNote.repository.js";

export const getMillProcessDebitNotesService = (userId) =>
  getMillProcessDebitNotesRepo(userId);

export const createMillProcessDebitNoteService = (userId, payload) =>
  createMillProcessDebitNoteRepo(userId, payload);

export const updateMillProcessDebitNoteService = (userId, id, payload) =>
  updateMillProcessDebitNoteRepo(userId, id, payload);

export const deleteMillProcessDebitNoteService = (userId, id) =>
  deleteMillProcessDebitNoteRepo(userId, id);
