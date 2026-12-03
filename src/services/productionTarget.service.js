import {
  getProductionTargetsRepo,
  createProductionTargetRepo,
  updateProductionTargetRepo,
  deleteProductionTargetRepo,
} from "../repositories/productionTarget.repository.js";

export const getProductionTargetsService = (userId) =>
  getProductionTargetsRepo(userId);

export const createProductionTargetService = (userId, payload) =>
  createProductionTargetRepo(userId, payload);

export const updateProductionTargetService = (userId, id, payload) =>
  updateProductionTargetRepo(userId, id, payload);

export const deleteProductionTargetService = (userId, id) =>
  deleteProductionTargetRepo(userId, id);
