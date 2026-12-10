import { syncAndGetStitchingStatusRepo } from "../repositories/stitchingStatus.repository.js";

export const getStitchingStatusService = async (userId) => {
  return syncAndGetStitchingStatusRepo(userId);
};
