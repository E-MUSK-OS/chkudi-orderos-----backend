import {
  createMillProcessInvoiceRepo,
  deleteMillProcessInvoiceRepo,
  getMillProcessInvoicesRepo,
  updateMillProcessInvoiceRepo,
} from "../repositories/millProcessInvoice.repository.js";

export const getMillProcessInvoicesService = (userId) =>
  getMillProcessInvoicesRepo(userId);

export const createMillProcessInvoiceService = (userId, payload) =>
  createMillProcessInvoiceRepo(userId, payload);

export const updateMillProcessInvoiceService = (userId, id, payload) =>
  updateMillProcessInvoiceRepo(userId, id, payload);

export const deleteMillProcessInvoiceService = (userId, id) =>
  deleteMillProcessInvoiceRepo(userId, id);
