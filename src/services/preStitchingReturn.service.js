import {
  createPreStitchingReturnRepo,
  deletePreStitchingReturnRepo,
  getPreStitchingReturnsRepo,
  updatePreStitchingReturnRepo,
} from "../repositories/preStitchingReturn.repository.js";

export const getPreStitchingReturnsService = async (userId) => {
  return getPreStitchingReturnsRepo(userId);
};

export const createPreStitchingReturnService = async (userId, payload) => {
  return createPreStitchingReturnRepo(userId, payload);
};

export const updatePreStitchingReturnService = async (userId, id, payload) => {
  return updatePreStitchingReturnRepo(userId, id, payload);
};

export const deletePreStitchingReturnService = async (userId, id) => {
  return deletePreStitchingReturnRepo(userId, id);
};
