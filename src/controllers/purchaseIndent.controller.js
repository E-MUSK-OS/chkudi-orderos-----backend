import {
  getPurchaseIndentHistoryService,
  getPurchaseIndentsService,
  updatePurchaseIndentService,
} from "../services/purchaseIndent.service.js";

export const getPurchaseIndents = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPurchaseIndentsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePurchaseIndent = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePurchaseIndentService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getPurchaseIndentHistory = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const sku = String(req.query?.sku || "");
    const data = await getPurchaseIndentHistoryService(userId, sku);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
