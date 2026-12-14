import {
  dispatchReadyItemsRepo,
  syncAndGetReadyToDispatchRepo,
} from "../repositories/readyToDispatch.repository.js";

export const getReadyToDispatchService = (userId) => syncAndGetReadyToDispatchRepo(userId);
export const dispatchReadyItemsService = (userId, ids, action) =>
  dispatchReadyItemsRepo(userId, ids, action);
