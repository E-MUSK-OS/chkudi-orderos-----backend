import {
  createSetMakingRepo,
  deleteSetMakingRepo,
  getSetMakingsRepo,
  submitSetMakingStockInRepo,
  updateSetMakingRepo,
} from "../repositories/setMaking.repository.js";

export const getSetMakingsService = (userId) => getSetMakingsRepo(userId);
export const createSetMakingService = (userId, payload) => createSetMakingRepo(userId, payload);
export const updateSetMakingService = (userId, id, payload) => updateSetMakingRepo(userId, id, payload);
export const deleteSetMakingService = (userId, id) => deleteSetMakingRepo(userId, id);
export const submitSetMakingStockInService = (userId, payload) =>
  submitSetMakingStockInRepo(userId, payload);
