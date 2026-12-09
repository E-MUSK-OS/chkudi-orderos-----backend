import {
  createStitchingReturnService,
  deleteStitchingReturnService,
  getStitchingReturnsService,
  updateStitchingReturnService,
} from "../services/stitchingReturn.service.js";

export const getStitchingReturns = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingReturnsService(userId);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await createStitchingReturnService(userId, req.body || {});
    return res.status(201).json({
      success: true,
      message: "Stitching return created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await updateStitchingReturnService(
      userId,
      req.params.id,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      message: "Stitching return updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await deleteStitchingReturnService(userId, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Stitching return deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
