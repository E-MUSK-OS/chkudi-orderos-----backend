import {
  createFinishingReturnRepo,
  deleteFinishingReturnRepo,
  getFinishingReturnsRepo,
} from "../repositories/finishingReturn.repository.js";

export const getFinishingReturnsService = (userId) => getFinishingReturnsRepo(userId);
export const createFinishingReturnService = (userId, payload) => createFinishingReturnRepo(userId, payload);
export const deleteFinishingReturnService = (userId, id) => deleteFinishingReturnRepo(userId, id);
