import {
  syncAndGetCuttingStatusRepo,
  updateCuttingLotStatusValueRepo,
} from "../repositories/cuttingStatus.repository.js";

export const getCuttingStatusService = async (userId) => {
  return syncAndGetCuttingStatusRepo(userId);
};

export const updateCuttingLotStatusService = async (userId, lotNo, status) => {
  return updateCuttingLotStatusValueRepo(userId, lotNo, status);
};
