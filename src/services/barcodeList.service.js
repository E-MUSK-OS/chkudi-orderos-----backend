import {
  getBarcodeListRepo,
  scanBundleBarcodeRepo,
  updateBarcodePrintStatusRepo,
} from "../repositories/barcodeList.repository.js";

export const getBarcodeListService = async (userId, filters) => {
  return getBarcodeListRepo(userId, filters);
};

export const scanBundleBarcodeService = async (userId, payload) => {
  return scanBundleBarcodeRepo(userId, payload);
};

export const updateBarcodePrintStatusService = async (userId, payload) => {
  return updateBarcodePrintStatusRepo(userId, payload);
};
