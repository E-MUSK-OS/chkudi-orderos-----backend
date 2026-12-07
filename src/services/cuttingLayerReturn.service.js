import {
  createCuttingLayerReturnRepo,
  deleteCuttingLayerReturnRepo,
  getCuttingLayerReturnsRepo,
  updateCuttingLayerReturnRepo,
} from "../repositories/cuttingLayerReturn.repository.js";

export const getCuttingLayerReturnsService = async (userId) => {
  return getCuttingLayerReturnsRepo(userId);
};

export const createCuttingLayerReturnService = async (userId, payload) => {
  return createCuttingLayerReturnRepo(userId, payload);
};

export const updateCuttingLayerReturnService = async (userId, id, payload) => {
  return updateCuttingLayerReturnRepo(userId, id, payload);
};

export const deleteCuttingLayerReturnService = async (userId, id) => {
  return deleteCuttingLayerReturnRepo(userId, id);
};
