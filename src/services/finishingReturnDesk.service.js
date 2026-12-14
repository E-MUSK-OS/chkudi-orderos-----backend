import {
  createFinishingReturnDeskRepo,
  deleteFinishingReturnDeskRepo,
  getFinishingReturnDeskRepo,
} from "../repositories/finishingReturnDesk.repository.js";

export const getFinishingReturnDeskService = (userId) => getFinishingReturnDeskRepo(userId);
export const createFinishingReturnDeskService = (userId, payload) =>
  createFinishingReturnDeskRepo(userId, payload);
export const deleteFinishingReturnDeskService = (userId, id) =>
  deleteFinishingReturnDeskRepo(userId, id);
