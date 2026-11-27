import {
  getNextMaterialPurchaseDebitNoteNoService,
  createMaterialPurchaseDebitNoteService,
  findMaterialPurchaseDebitNotesService,
  findMaterialPurchaseDebitNoteByIdService,
  findSupplierMaterialInvoicesForDnService,
  updateMaterialPurchaseDebitNoteService,
  deleteMaterialPurchaseDebitNoteService,
  exportMaterialPurchaseDebitNotesToExcel,
} from "../services/materialPurchaseDebitNote.service.js";

export const getNextMaterialPurchaseDebitNoteNo = async (req, res, next) => {
  try {
    const nextDebitNoteNo = await getNextMaterialPurchaseDebitNoteNoService(
      req.user.id,
      req.query.type
    );
    return res.status(200).json({
      success: true,
      data: { nextDebitNoteNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createMaterialPurchaseDebitNote = async (req, res, next) => {
  try {
    const dn = await createMaterialPurchaseDebitNoteService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Material Purchase Debit Note created successfully.",
      data: dn,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseDebitNotes = async (req, res, next) => {
  try {
    const result = await findMaterialPurchaseDebitNotesService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseDebitNoteById = async (req, res, next) => {
  try {
    const dn = await findMaterialPurchaseDebitNoteByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: dn,
    });
  } catch (error) {
    next(error);
  }
};

export const getSupplierMaterialInvoicesForDn = async (req, res, next) => {
  try {
    const invoices = await findSupplierMaterialInvoicesForDnService(
      req.user.id,
      req.params.supplierId
    );
    return res.status(200).json({
      success: true,
      data: invoices,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaterialPurchaseDebitNote = async (req, res, next) => {
  try {
    const dn = await updateMaterialPurchaseDebitNoteService(
      req.params.id,
      req.user.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Material Purchase Debit Note updated successfully.",
      data: dn,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMaterialPurchaseDebitNote = async (req, res, next) => {
  try {
    await deleteMaterialPurchaseDebitNoteService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Material Purchase Debit Note deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportMaterialPurchaseDebitNotesExcel = async (req, res, next) => {
  try {
    const buffer = await exportMaterialPurchaseDebitNotesToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="material-debit-notes-${new Date().toISOString().split("T")[0]}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};
