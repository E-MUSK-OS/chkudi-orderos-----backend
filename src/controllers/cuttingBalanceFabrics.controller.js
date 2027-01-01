import { getCuttingBalanceFabricsService } from "../services/cuttingBalanceFabrics.service.js";

export const getCuttingBalanceFabricsController = async (req, res, next) => {
  try {
    const data = await getCuttingBalanceFabricsService(
      req.user.id,
      req.query || {}
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
