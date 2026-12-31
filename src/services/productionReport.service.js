import {
  getProductionReportOptionsRepo,
  getProductionReportRepo,
} from "../repositories/productionReport.repository.js";

export const getProductionReportOptionsService = async (
  userId,
  includeAllCompany
) => {
  return getProductionReportOptionsRepo(userId, includeAllCompany);
};

export const getProductionReportService = async (userId, filters) => {
  return getProductionReportRepo(userId, filters);
};
