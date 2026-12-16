import {
  createMillProcessReturnService,
  deleteMillProcessReturnService,
  getMillProcessReturnsService,
  updateMillProcessReturnService,
} from "../services/millProcessReturn.service.js";

const getUserId = (req) => req.user?.ownerId || req.user?.id;

export const getMillProcessReturns = async (req, res) => {
  try {
    const data = await getMillProcessReturnsService(getUserId(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to load Mill Process Returns." });
  }
};

export const createMillProcessReturn = async (req, res) => {
  try {
    const data = await createMillProcessReturnService(getUserId(req), req.body);
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to create Mill Process Return." });
  }
};

export const updateMillProcessReturn = async (req, res) => {
  try {
    const data = await updateMillProcessReturnService(
      getUserId(req),
      req.params.id,
      req.body
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to update Mill Process Return." });
  }
};

export const deleteMillProcessReturn = async (req, res) => {
  try {
    const data = await deleteMillProcessReturnService(getUserId(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to delete Mill Process Return." });
  }
};
