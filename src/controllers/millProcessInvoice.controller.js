import {
  createMillProcessInvoiceService,
  deleteMillProcessInvoiceService,
  getMillProcessInvoicesService,
  updateMillProcessInvoiceService,
} from "../services/millProcessInvoice.service.js";

const getUserId = (req) => req.user?.ownerId || req.user?.id;

export const getMillProcessInvoices = async (req, res) => {
  try {
    const data = await getMillProcessInvoicesService(getUserId(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to load Mill Process Invoices." });
  }
};

export const createMillProcessInvoice = async (req, res) => {
  try {
    const data = await createMillProcessInvoiceService(getUserId(req), req.body);
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to create Mill Process Invoice." });
  }
};

export const updateMillProcessInvoice = async (req, res) => {
  try {
    const data = await updateMillProcessInvoiceService(
      getUserId(req),
      req.params.id,
      req.body
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to update Mill Process Invoice." });
  }
};

export const deleteMillProcessInvoice = async (req, res) => {
  try {
    const data = await deleteMillProcessInvoiceService(getUserId(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || "Failed to delete Mill Process Invoice." });
  }
};
