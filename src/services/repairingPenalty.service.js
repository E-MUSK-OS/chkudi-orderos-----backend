import {
  deleteRepairingPenaltyRepo,
  getRepairingPenaltiesRepo,
} from "../repositories/repairingPenalty.repository.js";

export const getRepairingPenaltiesService = (userId) =>
  getRepairingPenaltiesRepo(userId);
export const deleteRepairingPenaltyService = (userId, id) =>
  deleteRepairingPenaltyRepo(userId, id);
