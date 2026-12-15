import {
  deleteRepairingPenaltyService,
  getRepairingPenaltiesService,
} from "../services/repairingPenalty.service.js";

export const getRepairingPenalties = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getRepairingPenaltiesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteRepairingPenalty = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteRepairingPenaltyService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
