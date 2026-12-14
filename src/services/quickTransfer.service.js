import {
  createQuickTransferRepo,
  deleteQuickTransferRepo,
  getQuickTransfersRepo,
} from "../repositories/quickTransfer.repository.js";

export const getQuickTransfersService = (userId) => getQuickTransfersRepo(userId);
export const createQuickTransferService = (userId, payload) =>
  createQuickTransferRepo(userId, payload);
export const deleteQuickTransferService = (userId, id) =>
  deleteQuickTransferRepo(userId, id);
