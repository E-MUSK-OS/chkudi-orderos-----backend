import {
  createMillProcessOrderRepo,
  deleteMillProcessOrderRepo,
  getMillProcessOrdersRepo,
  updateMillProcessOrderRepo,
} from "../repositories/millProcessOrder.repository.js";

export const getMillProcessOrdersService = (userId) =>
  getMillProcessOrdersRepo(userId);
export const createMillProcessOrderService = (userId, payload) =>
  createMillProcessOrderRepo(userId, payload);
export const updateMillProcessOrderService = (userId, id, payload) =>
  updateMillProcessOrderRepo(userId, id, payload);
export const deleteMillProcessOrderService = (userId, id) =>
  deleteMillProcessOrderRepo(userId, id);
