import {
  getOutSideJobWorkChallansRepo,
  getOutSideJobWorkChallanByIdRepo,
  createOutSideJobWorkChallanRepo,
  updateOutSideJobWorkChallanRepo,
  deleteOutSideJobWorkChallanRepo,
} from "../repositories/outSideJobWorkChallan.repository.js";

export const getOutSideJobWorkChallansService = async (userId) => {
  return getOutSideJobWorkChallansRepo(userId);
};

export const getOutSideJobWorkChallanByIdService = async (userId, id) => {
  return getOutSideJobWorkChallanByIdRepo(userId, id);
};

export const createOutSideJobWorkChallanService = async (userId, payload) => {
  return createOutSideJobWorkChallanRepo(userId, payload);
};

export const updateOutSideJobWorkChallanService = async (userId, id, payload) => {
  return updateOutSideJobWorkChallanRepo(userId, id, payload);
};

export const deleteOutSideJobWorkChallanService = async (userId, id) => {
  return deleteOutSideJobWorkChallanRepo(userId, id);
};
