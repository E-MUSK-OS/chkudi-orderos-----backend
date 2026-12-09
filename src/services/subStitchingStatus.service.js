import { syncAndGetSubStitchingStatusRepo } from "../repositories/subStitchingStatus.repository.js";

export const getSubStitchingStatusService = async (userId) => {
  return syncAndGetSubStitchingStatusRepo(userId);
};
