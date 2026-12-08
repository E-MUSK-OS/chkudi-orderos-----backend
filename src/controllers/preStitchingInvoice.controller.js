import {
  createPreStitchingInvoiceService,
  deletePreStitchingInvoiceService,
  getPreStitchingInvoicesService,
  updatePreStitchingInvoiceService,
} from "../services/preStitchingInvoice.service.js";

export const getPreStitchingInvoices = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreStitchingInvoicesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreStitchingInvoiceService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreStitchingInvoiceService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreStitchingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreStitchingInvoiceService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
