import {
  createFinishingBundleIssueService,
  deleteFinishingBundleIssueService,
  getFinishingBundleIssuesService,
  updateFinishingBundleIssueService,
} from "../services/finishingBundleIssue.service.js";

export const getFinishingBundleIssues = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getFinishingBundleIssuesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createFinishingBundleIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createFinishingBundleIssueService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateFinishingBundleIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateFinishingBundleIssueService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteFinishingBundleIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteFinishingBundleIssueService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
