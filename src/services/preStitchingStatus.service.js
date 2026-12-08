import {
  syncAndGetPreStitchingStatusRepo,
  updatePreStitchingLotStatusValueRepo,
} from "../repositories/preStitchingStatus.repository.js";

export const getPreStitchingStatusService = async (userId) => {
  return syncAndGetPreStitchingStatusRepo(userId);
};

export const updatePreStitchingLotStatusService = async (userId, lotNo, status) => {
  return updatePreStitchingLotStatusValueRepo(userId, lotNo, status);
};
