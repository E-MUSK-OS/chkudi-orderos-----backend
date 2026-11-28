import {
  getAmazonReportService,
  getRemunerationSalaryReportService,
  getTallyExportReportService,
  getProfitLossReportService,
  getPurchaseAccountReportService,
  getSalesAccountReportService,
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
