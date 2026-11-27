import ExcelJS from "exceljs";
import {
  getNextMaterialPurchaseInvoiceNoRepo,
  createMaterialPurchaseInvoiceRepo,
  findMaterialPurchaseInvoicesRepo,
  findMaterialPurchaseInvoiceByIdRepo,
  findSupplierPendingMaterialChallansRepo,
  updateMaterialPurchaseInvoiceRepo,
  deleteMaterialPurchaseInvoiceRepo,
} from "../repositories/materialPurchaseInvoice.repository.js";

export const getNextMaterialPurchaseInvoiceNoService = async (userId) => {
  return await getNextMaterialPurchaseInvoiceNoRepo(userId);
};

export const createMaterialPurchaseInvoiceService = async (userId, data) => {
  let invoiceNo = data.invoiceNo ? String(data.invoiceNo).trim() : "";
  if (!invoiceNo) {
    invoiceNo = await getNextMaterialPurchaseInvoiceNoRepo(userId);
  }
  const items = Array.isArray(data.items) ? data.items : [];
  return await createMaterialPurchaseInvoiceRepo(userId, { ...data, invoiceNo }, items);
};

export const findMaterialPurchaseInvoicesService = async (userId, filters = {}) => {
  return await findMaterialPurchaseInvoicesRepo(userId, filters);
};

export const findMaterialPurchaseInvoiceByIdService = async (id, userId) => {
  const invoice = await findMaterialPurchaseInvoiceByIdRepo(id, userId);
  if (!invoice) throw new Error("Material Purchase Invoice not found.");
  return invoice;
};

export const findSupplierPendingMaterialChallansService = async (userId, supplierId) => {
  return await findSupplierPendingMaterialChallansRepo(userId, supplierId);
};

export const updateMaterialPurchaseInvoiceService = async (id, userId, data) => {
  const items = Array.isArray(data.items) ? data.items : undefined;
  return await updateMaterialPurchaseInvoiceRepo(id, userId, data, items);
};

export const deleteMaterialPurchaseInvoiceService = async (id, userId) => {
  return await deleteMaterialPurchaseInvoiceRepo(id, userId);
};

export const exportMaterialPurchaseInvoicesToExcel = async (userId, filters = {}) => {
  const { invoices } = await findMaterialPurchaseInvoicesRepo(userId, {
    ...filters,
    page: 1,
    limit: 5000,
  });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Material Purchase Invoices");

  sheet.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Invoice No.", key: "invoiceNo", width: 20 },
    { header: "Date", key: "invoiceDate", width: 14 },
    { header: "Party", key: "supplierName", width: 28 },
    { header: "Party Bill No.", key: "partyBillNo", width: 18 },
    { header: "Party Challan No.", key: "partyChallanNo", width: 18 },
    { header: "Invoice Type", key: "invoiceType", width: 16 },
    { header: "Qty.", key: "totalQty", width: 14 },
    { header: "Net Amount.", key: "netAmount", width: 16 },
    { header: "Debit Note.", key: "debitNoteAmount", width: 14 },
    { header: "Disc. Debit Note.", key: "discDebitNoteAmount", width: 16 },
    { header: "Paid.", key: "paidAmount", width: 14 },
    { header: "Balance.", key: "balanceAmount", width: 14 },
    { header: "Payment Status.", key: "paymentStatus", width: 16 },
    { header: "DN Status.", key: "dnStatus", width: 14 },
  ];

  sheet.getRow(1).font = { bold: true };

  invoices.forEach((inv, idx) => {
    sheet.addRow({
      no: idx + 1,
      invoiceNo: inv.invoiceNo,
      invoiceDate: inv.invoiceDate
        ? new Date(inv.invoiceDate).toISOString().split("T")[0]
        : "",
      supplierName: inv.supplier?.partyName || inv.supplierName || "",
      partyBillNo: inv.partyBillNo || "",
      partyChallanNo: inv.partyChallanNo || "",
      invoiceType: inv.invoiceType || "Tax Invoice",
      totalQty: Number(inv.totalQty || 0),
      netAmount: Number(inv.netAmount || 0),
      debitNoteAmount: Number(inv.debitNoteAmount || 0),
      discDebitNoteAmount: Number(inv.discDebitNoteAmount || 0),
      paidAmount: Number(inv.paidAmount || 0),
      balanceAmount: Number(inv.balanceAmount ?? inv.netAmount ?? 0),
      paymentStatus: inv.paymentStatus || "Due",
      dnStatus: inv.dnStatus || "Pending",
    });
  });

  return await workbook.xlsx.writeBuffer();
};
