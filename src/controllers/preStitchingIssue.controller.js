import {
  createPreStitchingIssueService,
  deletePreStitchingIssueService,
  getPreStitchingIssuesService,
  updatePreStitchingIssueService,
} from "../services/preStitchingIssue.service.js";

export const getPreStitchingIssues = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreStitchingIssuesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreStitchingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreStitchingIssueService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreStitchingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreStitchingIssueService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreStitchingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreStitchingIssueService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
