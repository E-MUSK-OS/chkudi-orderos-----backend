import { getPreJobWorkReportService } from "../services/preJobWorkReport.service.js";

export const getPreJobWorkReport = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreJobWorkReportService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
