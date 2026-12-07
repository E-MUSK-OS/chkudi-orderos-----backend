import {
  getCuttingOrdersService,
  createCuttingOrderService,
  updateCuttingOrderService,
  deleteCuttingOrderService,
} from "../services/cuttingOrder.service.js";

export const getCuttingOrders = async (req, res, next) => {
  try {
    const data = await getCuttingOrdersService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createCuttingOrder = async (req, res, next) => {
  try {
    const data = await createCuttingOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Cutting Order created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateCuttingOrder = async (req, res, next) => {
  try {
    const data = await updateCuttingOrderService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Cutting Order updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteCuttingOrder = async (req, res, next) => {
  try {
    await deleteCuttingOrderService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Cutting Order deleted.",
    });
  } catch (err) {
    next(err);
  }
};
