import { getSubStitchingStatusService } from "../services/subStitchingStatus.service.js";

export const getSubStitchingStatus = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getSubStitchingStatusService(userId);
    return res.status(200).json({
      success: true,
      message: "Sub Stitching status fetched",
      data,
    });
  } catch (err) {
    next(err);
  }
};
