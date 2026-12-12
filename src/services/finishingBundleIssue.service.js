import {
  createFinishingBundleIssueRepo,
  deleteFinishingBundleIssueRepo,
  getFinishingBundleIssuesRepo,
  updateFinishingBundleIssueRepo,
} from "../repositories/finishingBundleIssue.repository.js";

export async function getFinishingBundleIssuesService(userId) {
  return getFinishingBundleIssuesRepo(userId);
}

export async function createFinishingBundleIssueService(userId, payload) {
  return createFinishingBundleIssueRepo(userId, payload);
}

export async function updateFinishingBundleIssueService(userId, id, payload) {
  return updateFinishingBundleIssueRepo(userId, id, payload);
}

export async function deleteFinishingBundleIssueService(userId, id) {
  return deleteFinishingBundleIssueRepo(userId, id);
}
