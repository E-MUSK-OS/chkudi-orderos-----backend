import { getMaterialPartyStockRepo } from "../repositories/materialPartyStock.repository.js";

export const getMaterialPartyStockService = async (userId, filters = {}) => {
  return getMaterialPartyStockRepo(userId, filters);
};
