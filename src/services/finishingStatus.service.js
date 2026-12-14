import { syncAndGetFinishingStatusRepo } from "../repositories/finishingStatus.repository.js";

export const getFinishingStatusService = async (userId) => {
  return syncAndGetFinishingStatusRepo(userId);
};
