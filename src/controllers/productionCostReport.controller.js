import {
  getCostReportOptionsService,
  getLotWiseCostReportService,
  getSkuWiseCostReportService,
  getSetSkuWiseCostReportService,
} from "../services/productionCostReport.service.js";

function parseCsvOrArray(val) {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === "string") {
    return val
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

export const getCostReportOptionsController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getCostReportOptionsService(userId);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getLotWiseCostReportController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const lots = parseCsvOrArray(req.query.lots ?? req.body?.lots);
    const data = await getLotWiseCostReportService(userId, lots);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getSkuWiseCostReportController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const skus = parseCsvOrArray(req.query.skus ?? req.body?.skus);
    const lots = parseCsvOrArray(req.query.lots ?? req.body?.lots);
    const data = await getSkuWiseCostReportService(userId, skus, lots);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getSetSkuWiseCostReportController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const setSkus = parseCsvOrArray(req.query.setSkus ?? req.body?.setSkus);
    const setLots = parseCsvOrArray(req.query.setLots ?? req.body?.setLots);
    const data = await getSetSkuWiseCostReportService(userId, setSkus, setLots);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
