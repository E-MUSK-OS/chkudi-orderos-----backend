import {
  getMaterialIssueOrdersService,
  createMaterialIssueOrderService,
  updateMaterialIssueOrderService,
  deleteMaterialIssueOrderService,
} from "../services/materialIssueOrder.service.js";

export const getMaterialIssueOrders = async (req, res, next) => {
  try {
    const data = await getMaterialIssueOrdersService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createMaterialIssueOrder = async (req, res, next) => {
  try {
    const data = await createMaterialIssueOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Material Issue Order created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateMaterialIssueOrder = async (req, res, next) => {
  try {
    const data = await updateMaterialIssueOrderService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Material Issue Order updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteMaterialIssueOrder = async (req, res, next) => {
  try {
    await deleteMaterialIssueOrderService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Material Issue Order deleted.",
    });
  } catch (err) {
    next(err);
  }
};
