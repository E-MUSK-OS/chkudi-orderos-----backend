import {
  createRepairingIssueService,
  deleteRepairingIssueService,
  getRepairingIssuesService,
  updateRepairingIssueService,
} from "../services/repairingIssue.service.js";

export const getRepairingIssues = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getRepairingIssuesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createRepairingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createRepairingIssueService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateRepairingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateRepairingIssueService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteRepairingIssue = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteRepairingIssueService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
