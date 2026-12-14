import {
  createFinishingInvoiceRepo,
  deleteFinishingInvoiceRepo,
  getFinishingInvoicesRepo,
  updateFinishingInvoiceRepo,
} from "../repositories/finishingInvoice.repository.js";

export const getFinishingInvoicesService = async (userId) => {
  return getFinishingInvoicesRepo(userId);
};

export const createFinishingInvoiceService = async (userId, payload) => {
  return createFinishingInvoiceRepo(userId, payload);
};

export const updateFinishingInvoiceService = async (userId, id, payload) => {
  return updateFinishingInvoiceRepo(userId, id, payload);
};

export const deleteFinishingInvoiceService = async (userId, id) => {
  return deleteFinishingInvoiceRepo(userId, id);
};
