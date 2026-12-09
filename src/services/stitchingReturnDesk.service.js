import {
  createStitchingReturnDeskRepo,
  deleteStitchingReturnDeskRepo,
  getStitchingReturnDeskRepo,
} from "../repositories/stitchingReturnDesk.repository.js";

export const getStitchingReturnDeskService = async (userId) => {
  return getStitchingReturnDeskRepo(userId);
};

export const createStitchingReturnDeskService = async (userId, payload) => {
  return createStitchingReturnDeskRepo(userId, payload);
};

export const deleteStitchingReturnDeskService = async (userId, id) => {
  return deleteStitchingReturnDeskRepo(userId, id);
};
