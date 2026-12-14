import {
  createInHouseJobWorkOrderRepo,
  deleteInHouseJobWorkOrderRepo,
  getInHouseJobWorkOrdersRepo,
  updateInHouseJobWorkOrderRepo,
} from "../repositories/inHouseJobWorkOrder.repository.js";

export const getInHouseJobWorkOrdersService = (userId) => getInHouseJobWorkOrdersRepo(userId);
export const createInHouseJobWorkOrderService = (userId, payload) =>
  createInHouseJobWorkOrderRepo(userId, payload);
export const updateInHouseJobWorkOrderService = (userId, id, payload) =>
  updateInHouseJobWorkOrderRepo(userId, id, payload);
export const deleteInHouseJobWorkOrderService = (userId, id) =>
  deleteInHouseJobWorkOrderRepo(userId, id);
