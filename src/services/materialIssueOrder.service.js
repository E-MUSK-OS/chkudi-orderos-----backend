import {
  createMaterialIssueOrderRepo,
  deleteMaterialIssueOrderRepo,
  getMaterialIssueOrdersRepo,
  updateMaterialIssueOrderRepo,
} from "../repositories/materialIssueOrder.repository.js";

export const getMaterialIssueOrdersService = async (userId) => {
  return getMaterialIssueOrdersRepo(userId);
};

export const createMaterialIssueOrderService = async (userId, payload) => {
  return createMaterialIssueOrderRepo(userId, payload);
};

export const updateMaterialIssueOrderService = async (userId, id, payload) => {
  return updateMaterialIssueOrderRepo(userId, id, payload);
};

export const deleteMaterialIssueOrderService = async (userId, id) => {
  return deleteMaterialIssueOrderRepo(userId, id);
};
