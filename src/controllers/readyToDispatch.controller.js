import {
  dispatchReadyItemsService,
  getReadyToDispatchService,
} from "../services/readyToDispatch.service.js";

export const getReadyToDispatch = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getReadyToDispatchService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const dispatchReadyItems = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { ids, action } = req.body || {};
    const data = await dispatchReadyItemsService(userId, ids, action);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
