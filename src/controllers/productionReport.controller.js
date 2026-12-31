import {
  getProductionReportOptionsService,
  getProductionReportService,
} from "../services/productionReport.service.js";

export const getProductionReportOptionsController = async (req, res, next) => {
  try {
    const includeAll =
      req.query?.includeAllCompany === undefined
        ? true
        : String(req.query.includeAllCompany) !== "false";
    const data = await getProductionReportOptionsService(req.user.id, includeAll);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const getProductionReportController = async (req, res, next) => {
  try {
    const data = await getProductionReportService(req.user.id, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
