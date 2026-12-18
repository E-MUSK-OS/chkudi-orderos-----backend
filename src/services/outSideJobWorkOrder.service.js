import {
  createOutSideJobWorkOrderRepo,
  deleteOutSideJobWorkOrderRepo,
  getOutSideJobWorkOrdersRepo,
  updateOutSideJobWorkOrderRepo,
} from "../repositories/outSideJobWorkOrder.repository.js";

export const getOutSideJobWorkOrdersService = (userId) =>
  getOutSideJobWorkOrdersRepo(userId);
export const createOutSideJobWorkOrderService = (userId, payload) =>
  createOutSideJobWorkOrderRepo(userId, payload);
export const updateOutSideJobWorkOrderService = (userId, id, payload) =>
  updateOutSideJobWorkOrderRepo(userId, id, payload);
export const deleteOutSideJobWorkOrderService = (userId, id) =>
  deleteOutSideJobWorkOrderRepo(userId, id);
