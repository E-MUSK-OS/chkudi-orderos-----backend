import {
  createPreFinishingInvoiceRepo,
  deletePreFinishingInvoiceRepo,
  getPreFinishingInvoicesRepo,
  updatePreFinishingInvoiceRepo,
} from "../repositories/preFinishingInvoice.repository.js";

export const getPreFinishingInvoicesService = async (userId) => {
  return getPreFinishingInvoicesRepo(userId);
};

export const createPreFinishingInvoiceService = async (userId, payload) => {
  return createPreFinishingInvoiceRepo(userId, payload);
};

export const updatePreFinishingInvoiceService = async (userId, id, payload) => {
  return updatePreFinishingInvoiceRepo(userId, id, payload);
};

export const deletePreFinishingInvoiceService = async (userId, id) => {
  return deletePreFinishingInvoiceRepo(userId, id);
};
