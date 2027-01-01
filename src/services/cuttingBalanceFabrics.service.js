import { getCuttingBalanceFabricsRepo } from "../repositories/cuttingBalanceFabrics.repository.js";

export const getCuttingBalanceFabricsService = async (userId, filters) => {
  return getCuttingBalanceFabricsRepo(userId, filters);
};
