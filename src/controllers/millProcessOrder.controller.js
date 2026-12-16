import {
  createMillProcessOrderService,
  deleteMillProcessOrderService,
  getMillProcessOrdersService,
  updateMillProcessOrderService,
} from "../services/millProcessOrder.service.js";

export const getMillProcessOrders = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getMillProcessOrdersService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createMillProcessOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createMillProcessOrderService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateMillProcessOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateMillProcessOrderService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteMillProcessOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteMillProcessOrderService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
