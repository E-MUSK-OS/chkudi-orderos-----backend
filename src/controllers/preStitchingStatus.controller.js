import {
  getPreStitchingStatusService,
  updatePreStitchingLotStatusService,
} from "../services/preStitchingStatus.service.js";

export const getPreStitchingStatus = async (req, res, next) => {
  try {
    const data = await getPreStitchingStatusService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreStitchingLotStatus = async (req, res, next) => {
  try {
    const data = await updatePreStitchingLotStatusService(
      req.user.id,
      req.params.lotNo,
      req.body?.status
    );
    return res.status(200).json({
      success: true,
      message: "Pre stitching lot status updated.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
