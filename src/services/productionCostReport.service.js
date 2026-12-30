import {
  getCostReportOptionsRepo,
  getLotWiseCostReportRepo,
  getSkuWiseCostReportRepo,
  getSetSkuWiseCostReportRepo,
} from "../repositories/productionCostReport.repository.js";

export const getCostReportOptionsService = async (userId) => {
  return getCostReportOptionsRepo(userId);
};

export const getLotWiseCostReportService = async (userId, lotNos) => {
  return getLotWiseCostReportRepo(userId, lotNos);
};

export const getSkuWiseCostReportService = async (userId, skus, lots) => {
  return getSkuWiseCostReportRepo(userId, skus, lots);
};

export const getSetSkuWiseCostReportService = async (userId, setSkus, setLots) => {
  return getSetSkuWiseCostReportRepo(userId, setSkus, setLots);
};
