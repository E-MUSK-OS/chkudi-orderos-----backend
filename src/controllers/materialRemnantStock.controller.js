import {
  getMaterialRemnantStockService,
  toggleRemnantBasketFullService,
} from "../services/materialRemnantStock.service.js";

export const getMaterialRemnantStockController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const data = await getMaterialRemnantStockService(userId, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const toggleRemnantBasketFullController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const { basketId, isFull } = req.body || {};
    if (!basketId) {
      return res.status(400).json({ success: false, message: "basketId is required" });
    }
    const data = await toggleRemnantBasketFullService(userId, basketId, isFull);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
