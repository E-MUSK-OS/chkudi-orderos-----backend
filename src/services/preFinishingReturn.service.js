import {
  createPreFinishingReturnRepo,
  deletePreFinishingReturnRepo,
  getPreFinishingReturnsRepo,
  updatePreFinishingReturnRepo,
} from "../repositories/preFinishingReturn.repository.js";

export const getPreFinishingReturnsService = async (userId) => getPreFinishingReturnsRepo(userId);
export const createPreFinishingReturnService = async (userId, payload) => createPreFinishingReturnRepo(userId, payload);
export const updatePreFinishingReturnService = async (userId, id, payload) => updatePreFinishingReturnRepo(userId, id, payload);
export const deletePreFinishingReturnService = async (userId, id) => deletePreFinishingReturnRepo(userId, id);
