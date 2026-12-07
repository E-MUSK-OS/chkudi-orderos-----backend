import {
  getCuttingLayerReturnsService,
  createCuttingLayerReturnService,
  updateCuttingLayerReturnService,
  deleteCuttingLayerReturnService,
} from "../services/cuttingLayerReturn.service.js";

export const getCuttingLayerReturns = async (req, res, next) => {
  try {
    const data = await getCuttingLayerReturnsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createCuttingLayerReturn = async (req, res, next) => {
  try {
    const data = await createCuttingLayerReturnService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Layer & Return record created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateCuttingLayerReturn = async (req, res, next) => {
  try {
    const data = await updateCuttingLayerReturnService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Layer & Return record updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteCuttingLayerReturn = async (req, res, next) => {
  try {
    await deleteCuttingLayerReturnService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Layer & Return record deleted.",
    });
  } catch (err) {
    next(err);
  }
};
