import {
  createStitchingIssueService,
  deleteStitchingIssueService,
  listStitchingIssuesService,
  updateStitchingIssueService,
} from "../services/stitchingIssue.service.js";

export const getStitchingIssues = async (req, res, next) => {
  try {
    const data = await listStitchingIssuesService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStitchingIssue = async (req, res, next) => {
  try {
    const data = await createStitchingIssueService(req.user.id, req.body || {});
    return res.status(201).json({
      success: true,
      message: "Stitching issue created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateStitchingIssue = async (req, res, next) => {
  try {
    const data = await updateStitchingIssueService(
      req.user.id,
      req.params.id,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      message: "Stitching issue updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingIssue = async (req, res, next) => {
  try {
    const data = await deleteStitchingIssueService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Stitching issue deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
