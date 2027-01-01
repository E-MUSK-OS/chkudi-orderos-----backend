import { getProductionHistoryService } from "../services/productionHistory.service.js";

export const getProductionHistoryController = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const barcode = String(req.query?.barcode || "").trim();
    if (!barcode) {
      return res.status(400).json({ success: false, message: "Barcode is required" });
    }

    const data = await getProductionHistoryService(userId, barcode);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message || "Error loading production history",
      });
    }
    return next(err);
  }
};
