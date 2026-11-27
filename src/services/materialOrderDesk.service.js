import {
  getOrderDeskSummaryRepo,
  getOrderDeskLotsRepo,
  createOrderDeskLotRepo,
  updateOrderDeskLotSelectionRepo,
  deleteOrderDeskLotRepo,
} from "../repositories/materialOrderDesk.repository.js";

export const getOrderDeskSummaryService = async (userId, query) => {
  return await getOrderDeskSummaryRepo(userId, query);
};

export const getOrderDeskLotsService = async (userId, query) => {
  return await getOrderDeskLotsRepo(userId, query);
};

export const createOrderDeskLotService = async (userId, data) => {
  if (!data?.masterSku || !data?.productSku) {
    throw new Error("Master SKU and Product SKU are required.");
  }
  return await createOrderDeskLotRepo(userId, data);
};

export const updateOrderDeskLotSelectionService = async (userId, data) => {
  return await updateOrderDeskLotSelectionRepo(userId, data);
};

export const deleteOrderDeskLotService = async (id, userId) => {
  return await deleteOrderDeskLotRepo(id, userId);
};
