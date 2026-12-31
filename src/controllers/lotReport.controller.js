import { getLotReportService } from "../services/lotReport.service.js";

export const getLotReportController = async (req, res, next) => {
  try {
    const data = await getLotReportService(req.user.id, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
