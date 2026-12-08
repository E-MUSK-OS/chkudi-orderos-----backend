import {
  createPreStitchingIssueRepo,
  deletePreStitchingIssueRepo,
  getPreStitchingIssuesRepo,
  updatePreStitchingIssueRepo,
} from "../repositories/preStitchingIssue.repository.js";

export const getPreStitchingIssuesService = async (userId) => {
  return getPreStitchingIssuesRepo(userId);
};

export const createPreStitchingIssueService = async (userId, payload) => {
  return createPreStitchingIssueRepo(userId, payload);
};

export const updatePreStitchingIssueService = async (userId, id, payload) => {
  return updatePreStitchingIssueRepo(userId, id, payload);
};

export const deletePreStitchingIssueService = async (userId, id) => {
  return deletePreStitchingIssueRepo(userId, id);
};
