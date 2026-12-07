import {
  getCuttingStatusService,
  updateCuttingLotStatusService,
} from "../services/cuttingStatus.service.js";

export const getCuttingStatus = async (req, res, next) => {
  try {
    const data = await getCuttingStatusService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateCuttingLotStatus = async (req, res, next) => {
  try {
    const data = await updateCuttingLotStatusService(
      req.user.id,
      req.params.lotNo,
      req.body?.status
    );
    return res.status(200).json({
      success: true,
      message: "Cutting lot status updated.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
