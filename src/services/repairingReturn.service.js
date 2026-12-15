import {
  createRepairingReturnRepo,
  deleteRepairingReturnRepo,
  getRepairingReturnsRepo,
  updateRepairingReturnRepo,
} from "../repositories/repairingReturn.repository.js";

export const getRepairingReturnsService = (userId) => getRepairingReturnsRepo(userId);
export const createRepairingReturnService = (userId, payload) =>
  createRepairingReturnRepo(userId, payload);
export const updateRepairingReturnService = (userId, id, payload) =>
  updateRepairingReturnRepo(userId, id, payload);
export const deleteRepairingReturnService = (userId, id) =>
  deleteRepairingReturnRepo(userId, id);
