import { getPreJobWorkReportRepo } from "../repositories/preJobWorkReport.repository.js";

export const getPreJobWorkReportService = (userId) =>
  getPreJobWorkReportRepo(userId);
