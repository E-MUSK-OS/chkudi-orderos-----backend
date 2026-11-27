import ExcelJS from "exceljs";
import {
  getNextMaterialPurchaseDebitNoteNoRepo,
  createMaterialPurchaseDebitNoteRepo,
  findMaterialPurchaseDebitNotesRepo,
  findMaterialPurchaseDebitNoteByIdRepo,
  findSupplierMaterialInvoicesForDnRepo,
  updateMaterialPurchaseDebitNoteRepo,
  deleteMaterialPurchaseDebitNoteRepo,
} from "../repositories/materialPurchaseDebitNote.repository.js";

export const getNextMaterialPurchaseDebitNoteNoService = async (userId, type) => {
  const prefixType = type === "Discount" ? "DDN" : "DN";
  return await getNextMaterialPurchaseDebitNoteNoRepo(userId, prefixType);
};

export const createMaterialPurchaseDebitNoteService = async (userId, data) => {
  let debitNoteNo = data.debitNoteNo ? String(data.debitNoteNo).trim() : "";
  if (!debitNoteNo) {
    const prefixType = data.debitNoteType === "Discount" ? "DDN" : "DN";
    debitNoteNo = await getNextMaterialPurchaseDebitNoteNoRepo(userId, prefixType);
  }
  const items = Array.isArray(data.items) ? data.items : [];
  return await createMaterialPurchaseDebitNoteRepo(userId, { ...data, debitNoteNo }, items);
};

export const findMaterialPurchaseDebitNotesService = async (userId, filters = {}) => {
  return await findMaterialPurchaseDebitNotesRepo(userId, filters);
};

export const findMaterialPurchaseDebitNoteByIdService = async (id, userId) => {
  const dn = await findMaterialPurchaseDebitNoteByIdRepo(id, userId);
  if (!dn) throw new Error("Material Purchase Debit Note not found.");
  return dn;
};

export const findSupplierMaterialInvoicesForDnService = async (userId, supplierId) => {
  return await findSupplierMaterialInvoicesForDnRepo(userId, supplierId);
};

export const updateMaterialPurchaseDebitNoteService = async (id, userId, data) => {
  const items = Array.isArray(data.items) ? data.items : undefined;
  return await updateMaterialPurchaseDebitNoteRepo(id, userId, data, items);
};

export const deleteMaterialPurchaseDebitNoteService = async (id, userId) => {
  return await deleteMaterialPurchaseDebitNoteRepo(id, userId);
};

export const exportMaterialPurchaseDebitNotesToExcel = async (userId, filters = {}) => {
  const { debitNotes } = await findMaterialPurchaseDebitNotesRepo(userId, {
    ...filters,
    page: 1,
    limit: 5000,
  });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Material Debit Notes");

  sheet.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Debit Note No.", key: "debitNoteNo", width: 20 },
    { header: "Date.", key: "debitNoteDate", width: 14 },
    { header: "Party Name.", key: "supplierName", width: 28 },
    { header: "Quantity.", key: "totalQty", width: 14 },
    { header: "Net Amount.", key: "netAmount", width: 16 },
    { header: "Invoice Type.", key: "invoiceType", width: 18 },
    { header: "Prepared By.", key: "preparedBy", width: 18 },
  ];

  sheet.getRow(1).font = { bold: true };

  debitNotes.forEach((dn, idx) => {
    sheet.addRow({
      no: idx + 1,
      debitNoteNo: dn.debitNoteNo,
      debitNoteDate: dn.debitNoteDate
        ? new Date(dn.debitNoteDate).toISOString().split("T")[0]
        : "",
      supplierName: dn.supplier?.partyName || dn.supplierName || "",
      totalQty: Number(dn.totalQty || 0),
      netAmount: Number(dn.netAmount || 0),
      invoiceType: dn.invoiceType || "URD Tax Invoice",
      preparedBy: dn.preparedBy || "",
    });
  });

  return await workbook.xlsx.writeBuffer();
};
