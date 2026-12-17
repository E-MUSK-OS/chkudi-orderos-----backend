import {
  createPreJobWorkOrderService,
  deletePreJobWorkOrderService,
  getPreJobWorkOrdersService,
  updatePreJobWorkOrderService,
} from "../services/preJobWorkOrder.service.js";

export const getPreJobWorkOrders = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreJobWorkOrdersService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreJobWorkOrderService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreJobWorkOrderService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreJobWorkOrderService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
