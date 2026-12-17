import {
  createPreJobWorkReturnRepo,
  deletePreJobWorkReturnRepo,
  getPreJobWorkReturnsRepo,
  updatePreJobWorkReturnRepo,
} from "../repositories/preJobWorkReturn.repository.js";

export const getPreJobWorkReturnsService = (userId) =>
  getPreJobWorkReturnsRepo(userId);
export const createPreJobWorkReturnService = (userId, payload) =>
  createPreJobWorkReturnRepo(userId, payload);
export const updatePreJobWorkReturnService = (userId, id, payload) =>
  updatePreJobWorkReturnRepo(userId, id, payload);
export const deletePreJobWorkReturnService = (userId, id) =>
  deletePreJobWorkReturnRepo(userId, id);
