import {
  getMaterialRemnantStockRepo,
  toggleRemnantBasketFullRepo,
} from "../repositories/materialRemnantStock.repository.js";

export const getMaterialRemnantStockService = async (userId, filters) => {
  return getMaterialRemnantStockRepo(userId, filters);
};

export const toggleRemnantBasketFullService = async (userId, basketId, isFull) => {
  return toggleRemnantBasketFullRepo(userId, basketId, isFull);
};
