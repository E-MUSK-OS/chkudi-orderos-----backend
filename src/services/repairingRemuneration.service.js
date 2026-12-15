import {
  createRepairingRemunerationRepo,
  deleteRepairingRemunerationRepo,
  getRepairingRemunerationsRepo,
} from "../repositories/repairingRemuneration.repository.js";

export const getRepairingRemunerationsService = (userId) =>
  getRepairingRemunerationsRepo(userId);
export const createRepairingRemunerationService = (userId, payload) =>
  createRepairingRemunerationRepo(userId, payload);
export const deleteRepairingRemunerationService = (userId, id) =>
  deleteRepairingRemunerationRepo(userId, id);
