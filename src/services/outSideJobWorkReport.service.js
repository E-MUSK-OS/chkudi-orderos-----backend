import { getOutSideJobWorkReportRepo } from "../repositories/outSideJobWorkReport.repository.js";

export const getOutSideJobWorkReportService = async (userId) => {
  return getOutSideJobWorkReportRepo(userId);
};
