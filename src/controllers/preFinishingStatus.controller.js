import { getPreFinishingStatusService } from "../services/preFinishingStatus.service.js";

export const getPreFinishingStatus = async (req, res, next) => {
  try {
    const data = await getPreFinishingStatusService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
