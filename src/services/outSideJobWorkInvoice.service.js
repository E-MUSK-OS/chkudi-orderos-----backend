import {
  createOutSideJobWorkInvoiceRepo,
  deleteOutSideJobWorkInvoiceRepo,
  getOutSideJobWorkInvoicesRepo,
  updateOutSideJobWorkInvoiceRepo,
} from "../repositories/outSideJobWorkInvoice.repository.js";

export const getOutSideJobWorkInvoicesService = (userId) =>
  getOutSideJobWorkInvoicesRepo(userId);
export const createOutSideJobWorkInvoiceService = (userId, payload) =>
  createOutSideJobWorkInvoiceRepo(userId, payload);
export const updateOutSideJobWorkInvoiceService = (userId, id, payload) =>
  updateOutSideJobWorkInvoiceRepo(userId, id, payload);
export const deleteOutSideJobWorkInvoiceService = (userId, id) =>
  deleteOutSideJobWorkInvoiceRepo(userId, id);
