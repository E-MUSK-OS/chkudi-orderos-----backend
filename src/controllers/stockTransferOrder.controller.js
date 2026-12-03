import {
  getStockTransferOrdersService,
  createStockTransferOrderService,
  updateStockTransferOrderService,
  deleteStockTransferOrderService,
} from "../services/stockTransferOrder.service.js";

export const getStockTransferOrders = async (req, res, next) => {
  try {
    const data = await getStockTransferOrdersService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStockTransferOrder = async (req, res, next) => {
  try {
    const data = await createStockTransferOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Stock Transfer Order created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateStockTransferOrder = async (req, res, next) => {
  try {
    const data = await updateStockTransferOrderService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Stock Transfer Order updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStockTransferOrder = async (req, res, next) => {
  try {
    await deleteStockTransferOrderService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Stock Transfer Order deleted.",
    });
  } catch (err) {
    next(err);
  }
};
