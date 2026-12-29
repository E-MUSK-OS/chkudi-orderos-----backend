import {
  createPurchaseIndraftService,
  deletePurchaseIndraftService,
  getPurchaseIndraftsService,
  updatePurchaseIndraftService,
} from "../services/purchaseIndraft.service.js";

export const getPurchaseIndrafts = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPurchaseIndraftsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPurchaseIndraft = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPurchaseIndraftService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePurchaseIndraft = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePurchaseIndraftService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePurchaseIndraft = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePurchaseIndraftService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
