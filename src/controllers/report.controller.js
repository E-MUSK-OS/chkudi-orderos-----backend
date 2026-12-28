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
