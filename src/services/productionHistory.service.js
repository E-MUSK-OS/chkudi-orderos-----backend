import { getProductionHistoryByBarcodeRepo } from "../repositories/productionHistory.repository.js";

export const getProductionHistoryService = async (userId, barcode) => {
  return getProductionHistoryByBarcodeRepo(userId, barcode);
};
