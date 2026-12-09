import {
  createSubStitchingIssueReturnRepo,
  deleteSubStitchingIssueReturnRepo,
  listSubStitchingIssueReturnsRepo,
  updateSubStitchingIssueReturnRepo,
} from "../repositories/subStitchingIssueReturn.repository.js";

export const listSubStitchingIssueReturnsService = async (userId) => {
  return listSubStitchingIssueReturnsRepo(userId);
};

export const createSubStitchingIssueReturnService = async (userId, payload) => {
  return createSubStitchingIssueReturnRepo(userId, payload);
};

export const updateSubStitchingIssueReturnService = async (
  userId,
  id,
  payload
) => {
  return updateSubStitchingIssueReturnRepo(userId, id, payload);
};

export const deleteSubStitchingIssueReturnService = async (userId, id) => {
  return deleteSubStitchingIssueReturnRepo(userId, id);
};
