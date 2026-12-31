import { getLotReportRepo } from "../repositories/lotReport.repository.js";

export const getLotReportService = async (userId, filters) => {
  return getLotReportRepo(userId, filters);
};
