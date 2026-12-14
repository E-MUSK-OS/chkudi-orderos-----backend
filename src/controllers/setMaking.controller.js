import {
  createSetMakingService,
  deleteSetMakingService,
  getSetMakingsService,
  submitSetMakingStockInService,
  updateSetMakingService,
} from "../services/setMaking.service.js";

export const getSetMakings = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getSetMakingsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createSetMaking = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createSetMakingService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateSetMaking = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateSetMakingService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteSetMaking = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteSetMakingService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const submitSetMakingStockIn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await submitSetMakingStockInService(userId, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
