import { getOutSideJobWorkReportService } from "../services/outSideJobWorkReport.service.js";

export const getOutSideJobWorkReport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const data = await getOutSideJobWorkReportService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
