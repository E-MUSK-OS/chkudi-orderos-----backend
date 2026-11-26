import ExcelJS from "exceljs";
import {
  getNextPurchaseDebitNoteNoRepo,
  createPurchaseDebitNoteRepo,
  findPurchaseDebitNotesRepo,
  findPurchaseDebitNoteByIdRepo,
  updatePurchaseDebitNoteRepo,
  deletePurchaseDebitNoteRepo,
} from "../repositories/purchaseDebitNote.repository.js";

export const getNextPurchaseDebitNoteNoService = async (userId) => {
  return await getNextPurchaseDebitNoteNoRepo(userId);
};

export const createPurchaseDebitNoteService = async (userId, payload) => {
  const { items = [], ...data } = payload;
  if (!data.billingPartyName || !String(data.billingPartyName).trim()) {
    throw new Error("Party Name is required.");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one line item is required.");
  }
  if (!data.debitNoteNo || !String(data.debitNoteNo).trim()) {
    data.debitNoteNo = await getNextPurchaseDebitNoteNoRepo(userId);
  }
  return await createPurchaseDebitNoteRepo(userId, data, items);
};

export const getPurchaseDebitNotesService = async (userId, filters) => {
  return await findPurchaseDebitNotesRepo(userId, filters);
};

export const getPurchaseDebitNoteByIdService = async (id, userId) => {
  const dn = await findPurchaseDebitNoteByIdRepo(id, userId);
  if (!dn) throw new Error("Purchase Debit Note not found.");
  return dn;
};

export const updatePurchaseDebitNoteService = async (id, userId, payload) => {
  const { items = [], ...data } = payload;
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one line item is required.");
  }
  return await updatePurchaseDebitNoteRepo(id, userId, data, items);
};

export const deletePurchaseDebitNoteService = async (id, userId) => {
  return await deletePurchaseDebitNoteRepo(id, userId);
};

export const exportPurchaseDebitNotesToExcel = async (userId, filters) => {
  const { debitNotes } = await findPurchaseDebitNotesRepo(userId, { ...filters, limit: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Debit Notes");

  ws.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Debit Note No.", key: "debitNoteNo", width: 20 },
    { header: "Date", key: "date", width: 14 },
    { header: "Party Name", key: "partyName", width: 28 },
    { header: "Product SKU", key: "skus", width: 25 },
    { header: "Quantity", key: "qty", width: 12 },
    { header: "Net Amount", key: "netAmount", width: 16 },
    { header: "Invoice Type", key: "invoiceType", width: 16 },
    { header: "Prepared By", key: "preparedBy", width: 16 },
  ];

  debitNotes.forEach((dn, idx) => {
    const skus = Array.from(new Set((dn.items || []).map((it) => it.sku).filter(Boolean))).join(", ");
    ws.addRow({
      no: idx + 1,
      debitNoteNo: dn.debitNoteNo,
      date: dn.debitNoteDate ? new Date(dn.debitNoteDate).toISOString().split("T")[0] : "",
      partyName: dn.supplier?.partyName || dn.billingPartyName || "",
      skus,
      qty: dn.totalQuantity || 0,
      netAmount: dn.netAmount || 0,
      invoiceType: dn.invoiceType || "",
      preparedBy: dn.preparedBy || "",
    });
  });

  ws.getRow(1).font = { bold: true };
  return await wb.xlsx.writeBuffer();
};
