import {
  createPreJobWorkInvoiceService,
  deletePreJobWorkInvoiceService,
  getPreJobWorkInvoicesService,
  updatePreJobWorkInvoiceService,
} from "../services/preJobWorkInvoice.service.js";

export const getPreJobWorkInvoices = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getPreJobWorkInvoicesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPreJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createPreJobWorkInvoiceService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updatePreJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updatePreJobWorkInvoiceService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deletePreJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deletePreJobWorkInvoiceService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
