import {
  createStitchingInvoiceRepo,
  deleteStitchingInvoiceRepo,
  getStitchingInvoicesRepo,
  updateStitchingInvoiceRepo,
} from "../repositories/stitchingInvoice.repository.js";

export const getStitchingInvoicesService = async (userId) => {
  return getStitchingInvoicesRepo(userId);
};

export const createStitchingInvoiceService = async (userId, payload) => {
  return createStitchingInvoiceRepo(userId, payload);
};

export const updateStitchingInvoiceService = async (userId, id, payload) => {
  return updateStitchingInvoiceRepo(userId, id, payload);
};

export const deleteStitchingInvoiceService = async (userId, id) => {
  return deleteStitchingInvoiceRepo(userId, id);
};
