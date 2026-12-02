import {
  getMarketplacePoliciesRepo,
  createMarketplacePolicyRepo,
  updateMarketplacePolicyRepo,
  deleteMarketplacePolicyRepo,
} from "../repositories/marketplacePolicy.repository.js";

export const getMarketplacePoliciesService = async (userId) =>
  getMarketplacePoliciesRepo(userId);

export const createMarketplacePolicyService = async (userId, payload) =>
  createMarketplacePolicyRepo(userId, payload);

export const updateMarketplacePolicyService = async (userId, id, payload) =>
  updateMarketplacePolicyRepo(userId, id, payload);

export const deleteMarketplacePolicyService = async (userId, id) =>
  deleteMarketplacePolicyRepo(userId, id);
