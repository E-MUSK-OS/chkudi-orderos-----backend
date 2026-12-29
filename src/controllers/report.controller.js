import {
  getAmazonReportService,
  getRemunerationSalaryReportService,
  getRemunerationSalaryRunByIdService,
  saveRemunerationSalaryReportService,
  updateRemunerationSalaryStatusService,
  deleteRemunerationSalaryReportService,
  getTallyExportReportService,
  getProfitLossReportService,
  getPurchaseAccountReportService,
  getSalesAccountReportService,
  getSalesStockForecastingService,
  getProductRateReportService,
  getCustomReportService,
  getPlaAnalysisReportService,
  getReturnSummaryReportService,
  getReturnAnalysisReportService,
  exportReturnAnalysisExcelService,
  exportReturnSummaryExcelService,
  generateReturnClaimTemplateService,
  uploadReturnClaimTemplateService,
  getPurchaseAnalysisService,
  exportPurchaseAnalysisExcelService,
  exportReceivedChallansExcelService,
  getProductMappingDetailsService,
  exportProductMappingDetailsExcelService,
  updateProductMappingDetailService,
  deleteProductMappingDetailService,
} from "../services/report.service.js";

export const getAmazonReport = async (req, res, next) => {
  try {
    const data = await getAmazonReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getRemunerationSalaryReport = async (req, res, next) => {
  try {
    const data = await getRemunerationSalaryReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getRemunerationSalaryRunById = async (req, res, next) => {
  try {
    const data = await getRemunerationSalaryRunByIdService(req.user.id, req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const saveRemunerationSalaryReport = async (req, res, next) => {
  try {
    const data = await saveRemunerationSalaryReportService(req.user.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateRemunerationSalaryStatus = async (req, res, next) => {
  try {
    const data = await updateRemunerationSalaryStatusService(
      req.user.id,
      req.params.id,
      req.body?.status
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteRemunerationSalaryReport = async (req, res, next) => {
  try {
    const data = await deleteRemunerationSalaryReportService(req.user.id, req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getTallyExportReport = async (req, res, next) => {
  try {
    const data = await getTallyExportReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getProfitLossReport = async (req, res, next) => {
  try {
    const data = await getProfitLossReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getPurchaseAccountReport = async (req, res, next) => {
  try {
    const data = await getPurchaseAccountReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getSalesAccountReport = async (req, res, next) => {
  try {
    const data = await getSalesAccountReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getSalesStockForecastingReport = async (req, res, next) => {
  try {
    const data = await getSalesStockForecastingService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getProductRateReport = async (req, res, next) => {
  try {
    const data = await getProductRateReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getCustomReport = async (req, res, next) => {
  try {
    const data = await getCustomReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getPlaAnalysisReport = async (req, res, next) => {
  try {
    const data = await getPlaAnalysisReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getReturnSummaryReport = async (req, res, next) => {
  try {
    const data = await getReturnSummaryReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getReturnAnalysisReport = async (req, res, next) => {
  try {
    const data = await getReturnAnalysisReportService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const exportReturnAnalysisExcel = async (req, res, next) => {
  try {
    const buffer = await exportReturnAnalysisExcelService(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="return-analysis-${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const exportReturnSummaryExcel = async (req, res, next) => {
  try {
    const buffer = await exportReturnSummaryExcelService(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="return-summary-${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const downloadReturnClaimTemplate = async (_req, res, next) => {
  try {
    const buffer = await generateReturnClaimTemplateService();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="return-claim-template.xlsx"'
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const uploadReturnClaimTemplate = async (req, res, next) => {
  try {
    const data = await uploadReturnClaimTemplateService(req.user.id, req.file?.buffer);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getPurchaseAnalysis = async (req, res, next) => {
  try {
    const data = await getPurchaseAnalysisService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const exportPurchaseAnalysisExcel = async (req, res, next) => {
  try {
    const buffer = await exportPurchaseAnalysisExcelService(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="purchase-analysis-${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const exportReceivedChallansExcel = async (req, res, next) => {
  try {
    const buffer = await exportReceivedChallansExcelService(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="received-challans-${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const getProductMappingDetails = async (req, res, next) => {
  try {
    const data = await getProductMappingDetailsService(req.user.id, req.query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const exportProductMappingDetailsExcel = async (req, res, next) => {
  try {
    const buffer = await exportProductMappingDetailsExcelService(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="product-mapping-details-${new Date().toISOString().slice(0, 10)}.xlsx"`
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

export const updateProductMappingDetail = async (req, res, next) => {
  try {
    const data = await updateProductMappingDetailService(
      req.user.id,
      req.params.id,
      req.body?.productSku
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteProductMappingDetail = async (req, res, next) => {
  try {
    const data = await deleteProductMappingDetailService(req.user.id, req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
