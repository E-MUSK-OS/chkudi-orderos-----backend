import {
  getStockTransferOrdersRepo,
  createStockTransferOrderRepo,
  updateStockTransferOrderRepo,
  deleteStockTransferOrderRepo,
} from "../repositories/stockTransferOrder.repository.js";

export const getStockTransferOrdersService = (userId) =>
  getStockTransferOrdersRepo(userId);

export const createStockTransferOrderService = (userId, payload) =>
  createStockTransferOrderRepo(userId, payload);

export const updateStockTransferOrderService = (userId, id, payload) =>
  updateStockTransferOrderRepo(userId, id, payload);

export const deleteStockTransferOrderService = (userId, id) =>
  deleteStockTransferOrderRepo(userId, id);
