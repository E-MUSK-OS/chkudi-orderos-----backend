import {
  createSubStitchingReadyToReturnService,
  deleteSubStitchingReadyToReturnService,
  listSubStitchingReadyToReturnService,
  updateSubStitchingReadyToReturnService,
} from "../services/subStitchingReadyToReturn.service.js";

export const getSubStitchingReadyToReturn = async (req, res, next) => {
  try {
    const data = await listSubStitchingReadyToReturnService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createSubStitchingReadyToReturn = async (req, res, next) => {
  try {
    const data = await createSubStitchingReadyToReturnService(
      req.user.id,
      req.body || {}
    );
    return res.status(201).json({
      success: true,
      message: "Ready to return record created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSubStitchingReadyToReturn = async (req, res, next) => {
  try {
    const data = await updateSubStitchingReadyToReturnService(
      req.user.id,
      req.params.id,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      message: "Ready to return record updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteSubStitchingReadyToReturn = async (req, res, next) => {
  try {
    const data = await deleteSubStitchingReadyToReturnService(
      req.user.id,
      req.params.id
    );
    return res.status(200).json({
      success: true,
      message: "Ready to return record deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
