import {
  createRepairingIssueRepo,
  deleteRepairingIssueRepo,
  getRepairingIssuesRepo,
  updateRepairingIssueRepo,
} from "../repositories/repairingIssue.repository.js";

export const getRepairingIssuesService = (userId) => getRepairingIssuesRepo(userId);
export const createRepairingIssueService = (userId, payload) =>
  createRepairingIssueRepo(userId, payload);
export const updateRepairingIssueService = (userId, id, payload) =>
  updateRepairingIssueRepo(userId, id, payload);
export const deleteRepairingIssueService = (userId, id) =>
  deleteRepairingIssueRepo(userId, id);
