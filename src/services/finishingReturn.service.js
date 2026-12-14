import {
  createFinishingReturnRepo,
  deleteFinishingReturnRepo,
  getFinishingReturnsRepo,
  updateFinishingReturnRepo,
} from "../repositories/finishingReturn.repository.js";

export const getFinishingReturnsService = (userId) => getFinishingReturnsRepo(userId);
export const createFinishingReturnService = (userId, payload) => createFinishingReturnRepo(userId, payload);
export const updateFinishingReturnService = (userId, id, payload) => updateFinishingReturnRepo(userId, id, payload);
export const deleteFinishingReturnService = (userId, id) => deleteFinishingReturnRepo(userId, id);
