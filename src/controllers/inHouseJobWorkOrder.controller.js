import {
  createInHouseJobWorkOrderService,
  deleteInHouseJobWorkOrderService,
  getInHouseJobWorkOrdersService,
  updateInHouseJobWorkOrderService,
} from "../services/inHouseJobWorkOrder.service.js";

export const getInHouseJobWorkOrders = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getInHouseJobWorkOrdersService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createInHouseJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createInHouseJobWorkOrderService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateInHouseJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateInHouseJobWorkOrderService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteInHouseJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteInHouseJobWorkOrderService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
