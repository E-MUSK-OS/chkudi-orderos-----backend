import {
  createStitchingIssueRepo,
  deleteStitchingIssueRepo,
  listStitchingIssuesRepo,
  updateStitchingIssueRepo,
} from "../repositories/stitchingIssue.repository.js";

export const listStitchingIssuesService = async (userId) => {
  return listStitchingIssuesRepo(userId);
};

export const createStitchingIssueService = async (userId, payload) => {
  return createStitchingIssueRepo(userId, payload);
};

export const updateStitchingIssueService = async (userId, id, payload) => {
  return updateStitchingIssueRepo(userId, id, payload);
};

export const deleteStitchingIssueService = async (userId, id) => {
  return deleteStitchingIssueRepo(userId, id);
};
