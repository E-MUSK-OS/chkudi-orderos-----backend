import {
  createOutSideJobWorkInvoiceService,
  deleteOutSideJobWorkInvoiceService,
  getOutSideJobWorkInvoicesService,
  updateOutSideJobWorkInvoiceService,
} from "../services/outSideJobWorkInvoice.service.js";

export const getOutSideJobWorkInvoices = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getOutSideJobWorkInvoicesService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createOutSideJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createOutSideJobWorkInvoiceService(
      userId,
      req.body || {}
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateOutSideJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateOutSideJobWorkInvoiceService(
      userId,
      id,
      req.body || {}
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteOutSideJobWorkInvoice = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteOutSideJobWorkInvoiceService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
