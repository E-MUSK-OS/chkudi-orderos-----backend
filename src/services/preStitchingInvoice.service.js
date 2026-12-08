import {
  createPreStitchingInvoiceRepo,
  deletePreStitchingInvoiceRepo,
  getPreStitchingInvoicesRepo,
  updatePreStitchingInvoiceRepo,
} from "../repositories/preStitchingInvoice.repository.js";

export const getPreStitchingInvoicesService = async (userId) => {
  return getPreStitchingInvoicesRepo(userId);
};

export const createPreStitchingInvoiceService = async (userId, payload) => {
  return createPreStitchingInvoiceRepo(userId, payload);
};

export const updatePreStitchingInvoiceService = async (userId, id, payload) => {
  return updatePreStitchingInvoiceRepo(userId, id, payload);
};

export const deletePreStitchingInvoiceService = async (userId, id) => {
  return deletePreStitchingInvoiceRepo(userId, id);
};
