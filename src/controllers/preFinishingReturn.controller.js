import {
  createPreFinishingReturnService,
  deletePreFinishingReturnService,
  getPreFinishingReturnsService,
  updatePreFinishingReturnService,
} from "../services/preFinishingReturn.service.js";

export const getPreFinishingReturns = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getPreFinishingReturnsService(userId);
    return res.status(200).json({ success: true, data });
  } catch (err) { next(err); }
};

export const createPreFinishingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await createPreFinishingReturnService(userId, req.body || {});
    return res.status(201).json({ success: true, message: "Pre Finishing Return created successfully.", data });
  } catch (err) { next(err); }
};

export const updatePreFinishingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await updatePreFinishingReturnService(userId, req.params.id, req.body || {});
    return res.status(200).json({ success: true, message: "Pre Finishing Return updated successfully.", data });
  } catch (err) { next(err); }
};

export const deletePreFinishingReturn = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await deletePreFinishingReturnService(userId, req.params.id);
    return res.status(200).json({ success: true, message: "Pre Finishing Return deleted successfully.", data });
  } catch (err) { next(err); }
};
