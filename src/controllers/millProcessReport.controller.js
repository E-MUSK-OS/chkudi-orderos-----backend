import { getMillProcessReportService } from "../services/millProcessReport.service.js";

const getUserId = (req) => req.user?.ownerId || req.user?.id;

export const getMillProcessReport = async (req, res) => {
  try {
    const data = await getMillProcessReportService(getUserId(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to load Mill Process Report." });
  }
};
