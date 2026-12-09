import {
  createSubStitchingReadyToReturnRepo,
  deleteSubStitchingReadyToReturnRepo,
  listSubStitchingReadyToReturnRepo,
  updateSubStitchingReadyToReturnRepo,
} from "../repositories/subStitchingReadyToReturn.repository.js";

export const listSubStitchingReadyToReturnService = async (userId) => {
  return listSubStitchingReadyToReturnRepo(userId);
};

export const createSubStitchingReadyToReturnService = async (userId, payload) => {
  return createSubStitchingReadyToReturnRepo(userId, payload);
};

export const updateSubStitchingReadyToReturnService = async (
  userId,
  id,
  payload
) => {
  return updateSubStitchingReadyToReturnRepo(userId, id, payload);
};

export const deleteSubStitchingReadyToReturnService = async (userId, id) => {
  return deleteSubStitchingReadyToReturnRepo(userId, id);
};
