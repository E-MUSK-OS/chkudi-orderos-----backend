import {
  createStitchingReturnDeskService,
  deleteStitchingReturnDeskService,
  getStitchingReturnDeskService,
} from "../services/stitchingReturnDesk.service.js";

export const getStitchingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingReturnDeskService(userId);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStitchingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await createStitchingReturnDeskService(userId, req.body || {});
    return res.status(201).json({
      success: true,
      message: "Return Desk entry saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await deleteStitchingReturnDeskService(userId, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Return Desk entry deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
