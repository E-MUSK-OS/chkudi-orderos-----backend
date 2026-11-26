import {
  getNextPurchaseDebitNoteNoService,
  createPurchaseDebitNoteService,
  getPurchaseDebitNotesService,
  getPurchaseDebitNoteByIdService,
  updatePurchaseDebitNoteService,
  deletePurchaseDebitNoteService,
  exportPurchaseDebitNotesToExcel,
} from "../services/purchaseDebitNote.service.js";

export const getNextPurchaseDebitNoteNo = async (req, res, next) => {
  try {
    const nextDebitNoteNo = await getNextPurchaseDebitNoteNoService(req.user.id);
    return res.status(200).json({ success: true, data: { nextDebitNoteNo } });
  } catch (error) {
    next(error);
  }
};

export const createPurchaseDebitNote = async (req, res, next) => {
  try {
    const dn = await createPurchaseDebitNoteService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Purchase Debit Note created successfully",
      data: dn,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllPurchaseDebitNotes = async (req, res, next) => {
  try {
    const { debitNotes, total, page, limit } = await getPurchaseDebitNotesService(
      req.user.id,
      req.query
    );
    return res.status(200).json({
      success: true,
      data: debitNotes,
      meta: { total, page, limit },
    });
  } catch (error) {
    next(error);
  }
};

export const getPurchaseDebitNoteById = async (req, res, next) => {
  try {
    const dn = await getPurchaseDebitNoteByIdService(req.params.id, req.user.id);
    return res.status(200).json({ success: true, data: dn });
  } catch (error) {
    next(error);
  }
};

export const updatePurchaseDebitNote = async (req, res, next) => {
  try {
    const dn = await updatePurchaseDebitNoteService(req.params.id, req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Purchase Debit Note updated successfully",
      data: dn,
    });
  } catch (error) {
    next(error);
  }
};

export const deletePurchaseDebitNote = async (req, res, next) => {
  try {
    await deletePurchaseDebitNoteService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Purchase Debit Note deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const exportPurchaseDebitNotes = async (req, res, next) => {
  try {
    const buffer = await exportPurchaseDebitNotesToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="purchase_debit_notes.xlsx"'
    );
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
