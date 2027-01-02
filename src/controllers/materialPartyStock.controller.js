import { getMaterialPartyStockService } from "../services/materialPartyStock.service.js";

export const getMaterialPartyStockController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const data = await getMaterialPartyStockService(userId, req.query || {});
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};
