import {
  getSalesStockForecastingRepo,
  getProductRateReportRepo,
} from "../repositories/salesReport.repository.js";
import { getAmazonReportRepo } from "../repositories/report.repository.js";
import {
  getRemunerationSalaryReportRepo,
  getRemunerationSalaryRunByIdRepo,
  saveRemunerationSalaryReportRepo,
  updateRemunerationSalaryStatusRepo,
  deleteRemunerationSalaryReportRepo,
  getTallyExportReportRepo,
  getProfitLossReportRepo,
  getPurchaseAccountReportRepo,
  getSalesAccountReportRepo,
  getCustomReportRepo,
} from "../repositories/accountReport.repository.js";
import { getPlaAnalysisReportRepo } from "../repositories/promotionReport.repository.js";

export const getAmazonReportService = async (userId, filters) => {
  return getAmazonReportRepo(userId, filters);
};

export const getRemunerationSalaryReportService = async (userId, filters) =>
  getRemunerationSalaryReportRepo(userId, filters);

export const getRemunerationSalaryRunByIdService = async (userId, id) =>
  getRemunerationSalaryRunByIdRepo(userId, id);

export const saveRemunerationSalaryReportService = async (userId, payload) =>
  saveRemunerationSalaryReportRepo(userId, payload);

export const updateRemunerationSalaryStatusService = async (userId, id, status) =>
  updateRemunerationSalaryStatusRepo(userId, id, status);

export const deleteRemunerationSalaryReportService = async (userId, id) =>
  deleteRemunerationSalaryReportRepo(userId, id);

export const getTallyExportReportService = async (userId, filters) =>
  getTallyExportReportRepo(userId, filters);

export const getProfitLossReportService = async (userId, filters) =>
  getProfitLossReportRepo(userId, filters);

export const getPurchaseAccountReportService = async (userId, filters) =>
  getPurchaseAccountReportRepo(userId, filters);

export const getSalesAccountReportService = async (userId, filters) =>
  getSalesAccountReportRepo(userId, filters);

export const getSalesStockForecastingService = async (userId, filters) =>
  getSalesStockForecastingRepo(userId, filters);

export const getProductRateReportService = async (userId, filters) =>
  getProductRateReportRepo(userId, filters);

export const getCustomReportService = async (userId, filters) =>
  getCustomReportRepo(userId, filters);

export const getPlaAnalysisReportService = async (userId, filters) =>
  getPlaAnalysisReportRepo(userId, filters);
