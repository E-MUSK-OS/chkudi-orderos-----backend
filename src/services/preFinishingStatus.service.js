import { syncAndGetPreFinishingStatusRepo } from "../repositories/preFinishingStatus.repository.js";

export const getPreFinishingStatusService = async (userId) =>
  syncAndGetPreFinishingStatusRepo(userId);
