import {
  createPurchaseIndraftRepo,
  deletePurchaseIndraftRepo,
  getPurchaseIndraftsRepo,
  updatePurchaseIndraftRepo,
} from "../repositories/purchaseIndraft.repository.js";

export const getPurchaseIndraftsService = (userId) =>
  getPurchaseIndraftsRepo(userId);

export const createPurchaseIndraftService = (userId, payload) =>
  createPurchaseIndraftRepo(userId, payload);

export const updatePurchaseIndraftService = (userId, id, payload) =>
  updatePurchaseIndraftRepo(userId, id, payload);

export const deletePurchaseIndraftService = (userId, id) =>
  deletePurchaseIndraftRepo(userId, id);
