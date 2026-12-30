import {
  getProductionLotDetailRepo,
  getProductionLotListRepo,
} from "../repositories/productionLotStatus.repository.js";

export const getProductionLotListService = (userId) =>
  getProductionLotListRepo(userId);

export const getProductionLotDetailService = (userId, lotNo) =>
  getProductionLotDetailRepo(userId, lotNo);
