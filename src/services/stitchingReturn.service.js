import {
  createStitchingReturnRepo,
  deleteStitchingReturnRepo,
  getStitchingReturnsRepo,
  updateStitchingReturnRepo,
} from "../repositories/stitchingReturn.repository.js";

export const getStitchingReturnsService = async (userId) => {
  return getStitchingReturnsRepo(userId);
};

export const createStitchingReturnService = async (userId, payload) => {
  return createStitchingReturnRepo(userId, payload);
};

export const updateStitchingReturnService = async (userId, id, payload) => {
  return updateStitchingReturnRepo(userId, id, payload);
};

export const deleteStitchingReturnService = async (userId, id) => {
  return deleteStitchingReturnRepo(userId, id);
};
