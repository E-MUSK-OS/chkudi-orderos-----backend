import {
  createOutSideJobWorkOrderService,
  deleteOutSideJobWorkOrderService,
  getOutSideJobWorkOrdersService,
  updateOutSideJobWorkOrderService,
} from "../services/outSideJobWorkOrder.service.js";

export const getOutSideJobWorkOrders = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getOutSideJobWorkOrdersService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createOutSideJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createOutSideJobWorkOrderService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateOutSideJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateOutSideJobWorkOrderService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteOutSideJobWorkOrder = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteOutSideJobWorkOrderService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
