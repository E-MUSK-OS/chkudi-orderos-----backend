import {
  createMillProcessReturnRepo,
  deleteMillProcessReturnRepo,
  getMillProcessReturnsRepo,
  updateMillProcessReturnRepo,
} from "../repositories/millProcessReturn.repository.js";

export const getMillProcessReturnsService = (userId) =>
  getMillProcessReturnsRepo(userId);

export const createMillProcessReturnService = (userId, payload) =>
  createMillProcessReturnRepo(userId, payload);

export const updateMillProcessReturnService = (userId, id, payload) =>
  updateMillProcessReturnRepo(userId, id, payload);

export const deleteMillProcessReturnService = (userId, id) =>
  deleteMillProcessReturnRepo(userId, id);
