import {
  getCuttingReturnsService,
  createCuttingReturnService,
  updateCuttingReturnService,
  deleteCuttingReturnService,
} from "../services/cuttingReturn.service.js";

export const getCuttingReturns = async (req, res, next) => {
  try {
    const data = await getCuttingReturnsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createCuttingReturn = async (req, res, next) => {
  try {
    const data = await createCuttingReturnService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Cutting Return created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateCuttingReturn = async (req, res, next) => {
  try {
    const data = await updateCuttingReturnService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Cutting Return updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteCuttingReturn = async (req, res, next) => {
  try {
    await deleteCuttingReturnService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Cutting Return deleted.",
    });
  } catch (err) {
    next(err);
  }
};
