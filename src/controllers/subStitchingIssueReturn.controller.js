import {
  createSubStitchingIssueReturnService,
  deleteSubStitchingIssueReturnService,
  listSubStitchingIssueReturnsService,
  updateSubStitchingIssueReturnService,
} from "../services/subStitchingIssueReturn.service.js";

export const getSubStitchingIssueReturns = async (req, res, next) => {
  try {
    const data = await listSubStitchingIssueReturnsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createSubStitchingIssueReturn = async (req, res, next) => {
  try {
    const data = await createSubStitchingIssueReturnService(
      req.user.id,
      req.body || {}
    );
    return res.status(201).json({
      success: true,
      message: "Sub stitching record created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSubStitchingIssueReturn = async (req, res, next) => {
  try {
    const data = await updateSubStitchingIssueReturnService(
      req.user.id,
      req.params.id,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      message: "Sub stitching record updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteSubStitchingIssueReturn = async (req, res, next) => {
  try {
    const data = await deleteSubStitchingIssueReturnService(
      req.user.id,
      req.params.id
    );
    return res.status(200).json({
      success: true,
      message: "Sub stitching record deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
