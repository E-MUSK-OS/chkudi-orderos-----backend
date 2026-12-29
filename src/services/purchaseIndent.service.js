import {
  getPurchaseIndentHistoryRepo,
  getPurchaseIndentsRepo,
  updatePurchaseIndentRepo,
} from "../repositories/purchaseIndent.repository.js";

export const getPurchaseIndentsService = (userId) =>
  getPurchaseIndentsRepo(userId);

export const updatePurchaseIndentService = (userId, id, payload) =>
  updatePurchaseIndentRepo(userId, id, payload);

export const getPurchaseIndentHistoryService = (userId, sku) =>
  getPurchaseIndentHistoryRepo(userId, sku);
