import {
  createPreFinishingIssueRepo,
  deletePreFinishingIssueRepo,
  getPreFinishingIssuesRepo,
  updatePreFinishingIssueRepo,
} from "../repositories/preFinishingIssue.repository.js";

export async function getPreFinishingIssuesService(userId) {
  return getPreFinishingIssuesRepo(userId);
}

export async function createPreFinishingIssueService(userId, payload) {
  return createPreFinishingIssueRepo(userId, payload);
}

export async function updatePreFinishingIssueService(userId, id, payload) {
  return updatePreFinishingIssueRepo(userId, id, payload);
}

export async function deletePreFinishingIssueService(userId, id) {
  return deletePreFinishingIssueRepo(userId, id);
}
