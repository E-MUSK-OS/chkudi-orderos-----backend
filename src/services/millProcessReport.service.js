import { getMillProcessReportRepo } from "../repositories/millProcessReport.repository.js";

export const getMillProcessReportService = (userId) =>
  getMillProcessReportRepo(userId);
