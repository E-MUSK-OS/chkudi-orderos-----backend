import { getFinishingStatusService } from "../services/finishingStatus.service.js";

export const getFinishingStatus = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getFinishingStatusService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
