import {
  getProductionLotDetailService,
  getProductionLotListService,
} from "../services/productionLotStatus.service.js";

export const getProductionLotList = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getProductionLotListService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getProductionLotDetail = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { lotNo } = req.params;
    const data = await getProductionLotDetailService(userId, lotNo);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
