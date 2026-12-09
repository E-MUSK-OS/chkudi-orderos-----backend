import {
  createStitchingInvoiceService,
  deleteStitchingInvoiceService,
  getStitchingInvoicesService,
  updateStitchingInvoiceService,
} from "../services/stitchingInvoice.service.js";

export const getStitchingInvoices = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingInvoicesService(userId);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await createStitchingInvoiceService(userId, req.body || {});
    return res.status(201).json({
      success: true,
      message: "Stitching invoice created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await updateStitchingInvoiceService(
      userId,
      req.params.id,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      message: "Stitching invoice updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await deleteStitchingInvoiceService(userId, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Stitching invoice deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
