import {
  createCuttingReturnRepo,
  deleteCuttingReturnRepo,
  getCuttingReturnsRepo,
  updateCuttingReturnRepo,
} from "../repositories/cuttingReturn.repository.js";

export const getCuttingReturnsService = async (userId) => {
  return getCuttingReturnsRepo(userId);
};

export const createCuttingReturnService = async (userId, payload) => {
  return createCuttingReturnRepo(userId, payload);
};

export const updateCuttingReturnService = async (userId, id, payload) => {
  return updateCuttingReturnRepo(userId, id, payload);
};

export const deleteCuttingReturnService = async (userId, id) => {
  return deleteCuttingReturnRepo(userId, id);
};
