import {
  createPreJobWorkOrderRepo,
  deletePreJobWorkOrderRepo,
  getPreJobWorkOrdersRepo,
  updatePreJobWorkOrderRepo,
} from "../repositories/preJobWorkOrder.repository.js";

export const getPreJobWorkOrdersService = (userId) =>
  getPreJobWorkOrdersRepo(userId);
export const createPreJobWorkOrderService = (userId, payload) =>
  createPreJobWorkOrderRepo(userId, payload);
export const updatePreJobWorkOrderService = (userId, id, payload) =>
  updatePreJobWorkOrderRepo(userId, id, payload);
export const deletePreJobWorkOrderService = (userId, id) =>
  deletePreJobWorkOrderRepo(userId, id);
