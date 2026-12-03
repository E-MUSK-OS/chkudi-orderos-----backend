import {
  getProductionTargetsService,
  createProductionTargetService,
  updateProductionTargetService,
  deleteProductionTargetService,
} from "../services/productionTarget.service.js";

export const getProductionTargets = async (req, res, next) => {
  try {
    const data = await getProductionTargetsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createProductionTarget = async (req, res, next) => {
  try {
    const data = await createProductionTargetService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Production target created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProductionTarget = async (req, res, next) => {
  try {
    const data = await updateProductionTargetService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Production target updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteProductionTarget = async (req, res, next) => {
  try {
    await deleteProductionTargetService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Production target deleted.",
    });
  } catch (err) {
    next(err);
  }
};
