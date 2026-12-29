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
import {
  getReturnSummaryReportRepo,
  getReturnAnalysisReportRepo,
  exportReturnAnalysisExcelRepo,
  exportReturnSummaryExcelRepo,
  generateReturnClaimTemplateRepo,
  uploadReturnClaimTemplateRepo,
} from "../repositories/returnReport.repository.js";
import {
  getPurchaseAnalysisRepo,
  exportPurchaseAnalysisExcelRepo,
  exportReceivedChallansExcelRepo,
} from "../repositories/purchaseAnalysis.repository.js";
import {
  getProductMappingDetailsRepo,
  exportProductMappingDetailsExcelRepo,
  updateProductMappingDetailRepo,
  deleteProductMappingDetailRepo,
} from "../repositories/productMappingDetails.repository.js";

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

export const getReturnSummaryReportService = async (userId, filters) =>
  getReturnSummaryReportRepo(userId, filters);

export const getReturnAnalysisReportService = async (userId, filters) =>
  getReturnAnalysisReportRepo(userId, filters);

export const exportReturnAnalysisExcelService = async (userId, filters) =>
  exportReturnAnalysisExcelRepo(userId, filters);

export const exportReturnSummaryExcelService = async (userId, filters) =>
  exportReturnSummaryExcelRepo(userId, filters);

export const generateReturnClaimTemplateService = async () =>
  generateReturnClaimTemplateRepo();

export const uploadReturnClaimTemplateService = async (userId, fileBuffer) =>
  uploadReturnClaimTemplateRepo(userId, fileBuffer);

export const getPurchaseAnalysisService = async (userId, filters) =>
  getPurchaseAnalysisRepo(userId, filters);

export const exportPurchaseAnalysisExcelService = async (userId, filters) =>
  exportPurchaseAnalysisExcelRepo(userId, filters);

export const exportReceivedChallansExcelService = async (userId, filters) =>
  exportReceivedChallansExcelRepo(userId, filters);

export const getProductMappingDetailsService = async (userId, filters) =>
  getProductMappingDetailsRepo(userId, filters);

export const exportProductMappingDetailsExcelService = async (userId, filters) =>
  exportProductMappingDetailsExcelRepo(userId, filters);

export const updateProductMappingDetailService = async (userId, id, productSku) =>
  updateProductMappingDetailRepo(userId, id, productSku);

export const deleteProductMappingDetailService = async (userId, id) =>
  deleteProductMappingDetailRepo(userId, id);
