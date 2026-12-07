import {
  createCuttingOrderRepo,
  deleteCuttingOrderRepo,
  getCuttingOrdersRepo,
  updateCuttingOrderRepo,
} from "../repositories/cuttingOrder.repository.js";

export const getCuttingOrdersService = async (userId) => {
  return getCuttingOrdersRepo(userId);
};

export const createCuttingOrderService = async (userId, payload) => {
  return createCuttingOrderRepo(userId, payload);
};

export const updateCuttingOrderService = async (userId, id, payload) => {
  return updateCuttingOrderRepo(userId, id, payload);
};

export const deleteCuttingOrderService = async (userId, id) => {
  return deleteCuttingOrderRepo(userId, id);
};
