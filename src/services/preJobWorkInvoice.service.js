import {
  createPreJobWorkInvoiceRepo,
  deletePreJobWorkInvoiceRepo,
  getPreJobWorkInvoicesRepo,
  updatePreJobWorkInvoiceRepo,
} from "../repositories/preJobWorkInvoice.repository.js";

export const getPreJobWorkInvoicesService = (userId) =>
  getPreJobWorkInvoicesRepo(userId);
export const createPreJobWorkInvoiceService = (userId, payload) =>
  createPreJobWorkInvoiceRepo(userId, payload);
export const updatePreJobWorkInvoiceService = (userId, id, payload) =>
  updatePreJobWorkInvoiceRepo(userId, id, payload);
export const deletePreJobWorkInvoiceService = (userId, id) =>
  deletePreJobWorkInvoiceRepo(userId, id);
