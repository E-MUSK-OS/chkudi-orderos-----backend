import { getStitchingStatusService } from "../services/stitchingStatus.service.js";

export const getStitchingStatus = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingStatusService(userId);
    return res.status(200).json({
      success: true,
      message: "Stitching status fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
