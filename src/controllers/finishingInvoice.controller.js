import {
  createFinishingInvoiceService,
  deleteFinishingInvoiceService,
  getFinishingInvoicesService,
  updateFinishingInvoiceService,
} from "../services/finishingInvoice.service.js";

export const getFinishingInvoices = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getFinishingInvoicesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createFinishingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createFinishingInvoiceService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateFinishingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateFinishingInvoiceService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteFinishingInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteFinishingInvoiceService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
