import ExcelJS from "exceljs";
import {
  getNextSalesCreditNoteNoRepo,
  createSalesCreditNoteRepo,
  findSalesCreditNotesRepo,
  findSalesCreditNoteByIdRepo,
  updateSalesCreditNoteRepo,
  deleteSalesCreditNoteRepo,
} from "../repositories/salesCreditNote.repository.js";

export const getNextSalesCreditNoteNoService = async (userId) => {
  return await getNextSalesCreditNoteNoRepo(userId);
};

export const createSalesCreditNoteService = async (userId, payload) => {
  const { items = [], ...data } = payload;
  if (!data.billingPartyName || !String(data.billingPartyName).trim()) {
    throw new Error("Party Name is required.");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one line item is required.");
  }
  if (!data.creditNoteNo || !String(data.creditNoteNo).trim()) {
    data.creditNoteNo = await getNextSalesCreditNoteNoRepo(userId);
  }
  return await createSalesCreditNoteRepo(userId, data, items);
};

export const getSalesCreditNotesService = async (userId, filters) => {
  return await findSalesCreditNotesRepo(userId, filters);
};

export const getSalesCreditNoteByIdService = async (id, userId) => {
  const cn = await findSalesCreditNoteByIdRepo(id, userId);
  if (!cn) throw new Error("Sales Credit Note not found.");
  return cn;
};

export const updateSalesCreditNoteService = async (id, userId, payload) => {
  const { items = [], ...data } = payload;
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one line item is required.");
  }
  return await updateSalesCreditNoteRepo(id, userId, data, items);
};

export const deleteSalesCreditNoteService = async (id, userId) => {
  return await deleteSalesCreditNoteRepo(id, userId);
};

export const exportSalesCreditNotesToExcel = async (userId, filters) => {
  const { creditNotes } = await findSalesCreditNotesRepo(userId, { ...filters, limit: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Credit Notes");

  ws.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Credit Note No.", key: "creditNoteNo", width: 20 },
    { header: "Date", key: "date", width: 14 },
    { header: "Party Name", key: "partyName", width: 28 },
    { header: "Product SKU", key: "skus", width: 25 },
    { header: "Quantity", key: "qty", width: 12 },
    { header: "Net Amount", key: "netAmount", width: 16 },
    { header: "Sales For", key: "salesFor", width: 14 },
    { header: "Invoice Type", key: "invoiceType", width: 16 },
    { header: "Prepared By", key: "preparedBy", width: 16 },
  ];

  creditNotes.forEach((cn, idx) => {
    const skus = Array.from(new Set((cn.items || []).map((it) => it.sku).filter(Boolean))).join(", ");
    ws.addRow({
      no: idx + 1,
      creditNoteNo: cn.creditNoteNo,
      date: cn.creditNoteDate ? new Date(cn.creditNoteDate).toISOString().split("T")[0] : "",
      partyName: cn.party?.partyName || cn.billingPartyName || "",
      skus,
      qty: cn.totalQuantity || 0,
      netAmount: cn.netAmount || 0,
      salesFor: cn.salesFor || "",
      invoiceType: cn.invoiceType || "",
      preparedBy: cn.preparedBy || "",
    });
  });

  ws.getRow(1).font = { bold: true };
  return await wb.xlsx.writeBuffer();
};
