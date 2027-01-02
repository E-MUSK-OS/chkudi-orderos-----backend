import {
  getMaterialFreshStockService,
  syncMaterialFreshStockService,
  getMaterialRollDetailsService,
  getMaterialPlanningService,
} from "../services/materialFreshStock.service.js";

export const getMaterialFreshStockController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const data = await getMaterialFreshStockService(userId, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const syncMaterialFreshStockController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const result = await syncMaterialFreshStockService(userId);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

export const getMaterialRollDetailsController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const sku = String(req.query?.sku || "").trim();
    const data = await getMaterialRollDetailsService(userId, sku);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const getMaterialPlanningController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const sku = String(req.query?.sku || "").trim();
    const data = await getMaterialPlanningService(userId, sku);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
