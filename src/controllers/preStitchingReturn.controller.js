import {
  createPreStitchingReturnService,
  deletePreStitchingReturnService,
  getPreStitchingReturnsService,
  updatePreStitchingReturnService,
} from "../services/preStitchingReturn.service.js";

export const getPreStitchingReturns = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreStitchingReturnsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreStitchingReturnService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreStitchingReturnService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreStitchingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreStitchingReturnService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
