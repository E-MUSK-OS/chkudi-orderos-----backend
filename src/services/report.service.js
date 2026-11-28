import { getAmazonReportRepo } from "../repositories/report.repository.js";
import {
  getRemunerationSalaryReportRepo,
  getTallyExportReportRepo,
  getProfitLossReportRepo,
  getPurchaseAccountReportRepo,
  getSalesAccountReportRepo,
} from "../repositories/accountReport.repository.js";

export const getAmazonReportService = async (userId, filters) => {
  return getAmazonReportRepo(userId, filters);
};

export const getRemunerationSalaryReportService = async (userId, filters) =>
  getRemunerationSalaryReportRepo(userId, filters);

export const getTallyExportReportService = async (userId, filters) =>
  getTallyExportReportRepo(userId, filters);

export const getProfitLossReportService = async (userId, filters) =>
  getProfitLossReportRepo(userId, filters);

export const getPurchaseAccountReportService = async (userId, filters) =>
  getPurchaseAccountReportRepo(userId, filters);

export const getSalesAccountReportService = async (userId, filters) =>
  getSalesAccountReportRepo(userId, filters);
