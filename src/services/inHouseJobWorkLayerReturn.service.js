import {
  createInHouseJobWorkLayerReturnRepo,
  deleteInHouseJobWorkLayerReturnRepo,
  getInHouseJobWorkLayerReturnsRepo,
  updateInHouseJobWorkLayerReturnRepo,
} from "../repositories/inHouseJobWorkLayerReturn.repository.js";

export const getInHouseJobWorkLayerReturnsService = (userId) =>
  getInHouseJobWorkLayerReturnsRepo(userId);
export const createInHouseJobWorkLayerReturnService = (userId, payload) =>
  createInHouseJobWorkLayerReturnRepo(userId, payload);
export const updateInHouseJobWorkLayerReturnService = (userId, id, payload) =>
  updateInHouseJobWorkLayerReturnRepo(userId, id, payload);
export const deleteInHouseJobWorkLayerReturnService = (userId, id) =>
  deleteInHouseJobWorkLayerReturnRepo(userId, id);
