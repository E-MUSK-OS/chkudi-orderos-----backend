import {
  getBarcodeListService,
  scanBundleBarcodeService,
  updateBarcodePrintStatusService,
} from "../services/barcodeList.service.js";

export const getBarcodeListController = async (req, res, next) => {
  try {
    const data = await getBarcodeListService(req.user.id, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const scanBundleBarcodeController = async (req, res, next) => {
  try {
    const data = await scanBundleBarcodeService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const updateBarcodePrintStatusController = async (req, res, next) => {
  try {
    const data = await updateBarcodePrintStatusService(
      req.user.id,
      req.body || {}
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
