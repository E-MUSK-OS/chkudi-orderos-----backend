import {
  getNextSalesCreditNoteNoService,
  createSalesCreditNoteService,
  getSalesCreditNotesService,
  getSalesCreditNoteByIdService,
  updateSalesCreditNoteService,
  deleteSalesCreditNoteService,
  exportSalesCreditNotesToExcel,
} from "../services/salesCreditNote.service.js";

export const getNextSalesCreditNoteNo = async (req, res, next) => {
  try {
    const nextCreditNoteNo = await getNextSalesCreditNoteNoService(req.user.id);
    return res.status(200).json({ success: true, data: { nextCreditNoteNo } });
  } catch (error) {
    next(error);
  }
};

export const createSalesCreditNote = async (req, res, next) => {
  try {
    const cn = await createSalesCreditNoteService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Sales Credit Note created successfully",
      data: cn,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllSalesCreditNotes = async (req, res, next) => {
  try {
    const { creditNotes, total, page, limit } = await getSalesCreditNotesService(
      req.user.id,
      req.query
    );
    return res.status(200).json({
      success: true,
      data: creditNotes,
      meta: { total, page, limit },
    });
  } catch (error) {
    next(error);
  }
};

export const getSalesCreditNoteById = async (req, res, next) => {
  try {
    const cn = await getSalesCreditNoteByIdService(req.params.id, req.user.id);
    return res.status(200).json({ success: true, data: cn });
  } catch (error) {
    next(error);
  }
};

export const updateSalesCreditNote = async (req, res, next) => {
  try {
    const cn = await updateSalesCreditNoteService(req.params.id, req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Sales Credit Note updated successfully",
      data: cn,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteSalesCreditNote = async (req, res, next) => {
  try {
    await deleteSalesCreditNoteService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Sales Credit Note deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const exportSalesCreditNotes = async (req, res, next) => {
  try {
    const buffer = await exportSalesCreditNotesToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="sales_credit_notes.xlsx"'
    );
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
