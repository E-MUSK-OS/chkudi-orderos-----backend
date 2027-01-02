import {
  getMaterialFreshStockRepo,
  syncMaterialFreshStockRepo,
  getMaterialRollDetailsRepo,
  getMaterialPlanningRepo,
} from "../repositories/materialFreshStock.repository.js";

export const getMaterialFreshStockService = async (userId, filters) => {
  return getMaterialFreshStockRepo(userId, filters);
};

export const syncMaterialFreshStockService = async (userId) => {
  const count = await syncMaterialFreshStockRepo(userId);
  return { syncedCount: count };
};

export const getMaterialRollDetailsService = async (userId, sku) => {
  return getMaterialRollDetailsRepo(userId, sku);
};

export const getMaterialPlanningService = async (userId, sku) => {
  return getMaterialPlanningRepo(userId, sku);
};
