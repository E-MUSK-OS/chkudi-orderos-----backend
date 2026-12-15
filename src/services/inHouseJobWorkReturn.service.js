import {
  createInHouseJobWorkReturnRepo,
  deleteInHouseJobWorkReturnRepo,
  getInHouseJobWorkReturnsRepo,
  updateInHouseJobWorkReturnRepo,
} from "../repositories/inHouseJobWorkReturn.repository.js";

export const getInHouseJobWorkReturnsService = (userId) => getInHouseJobWorkReturnsRepo(userId);
export const createInHouseJobWorkReturnService = (userId, payload) =>
  createInHouseJobWorkReturnRepo(userId, payload);
export const updateInHouseJobWorkReturnService = (userId, id, payload) =>
  updateInHouseJobWorkReturnRepo(userId, id, payload);
export const deleteInHouseJobWorkReturnService = (userId, id) =>
  deleteInHouseJobWorkReturnRepo(userId, id);
