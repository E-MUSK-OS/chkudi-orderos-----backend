import ExcelJS from "exceljs";
import { cashVoucherRepository } from "../repositories/cashVoucher.repository.js";
import { AppError } from "../utils/AppError.js";

function parseDateInput(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const str = String(val).trim();
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const cashVoucherService = {
  async list(userId, query) {
    return cashVoucherRepository.findManyPaginated(userId, query);
  },

  async getById(id, userId) {
    const voucher = await cashVoucherRepository.findById(id, userId);
    if (!voucher) {
      throw new AppError("Cash voucher not found", 404);
    }
    return voucher;
  },

  async getNextVoucherNo(userId, entryType = "Payment") {
    const nextNo = await cashVoucherRepository.getNextVoucherNo(userId, entryType);
    return { nextVoucherNo: nextNo };
  },

  async getCashBooks(userIds) {
    const { cashParties } = await cashVoucherRepository.getCashBookSources(userIds);
    const books = [];
    const seen = new Set();

    for (const p of cashParties) {
      const label = (p.alias || p.partyName || "").trim();
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        books.push({
          id: `party_${p.id}`,
          label,
          source: "party",
        });
      }
    }

    if (!seen.has("cash in hand")) {
      books.unshift({
        id: "default_cash_in_hand",
        label: "Cash in Hand",
        source: "default",
      });
    }

    return books;
  },

  async create(userId, payload, currentUser) {
    const date = parseDateInput(payload.date);
    if (!date) {
      throw new AppError("Invalid voucher date", 400);
    }

    const voucherNo =
      payload.voucherNo ||
      (await cashVoucherRepository.getNextVoucherNo(userId, payload.entryType));

    const preparedBy =
      payload.preparedBy?.trim() ||
      currentUser?.fullName ||
      currentUser?.email ||
      "System";

    return cashVoucherRepository.create({
      userId,
      entryType: payload.entryType,
      voucherNo,
      date,
      cashBookId: payload.cashBookId || null,
      cashBookName: payload.cashBookName,
      partyId: payload.partyId || null,
      partyName: payload.partyName,
      accountCode: payload.accountCode || null,
      outstandingBalance: Number(payload.outstandingBalance || 0),
      address: payload.address || null,
      groupName: payload.groupName || null,
      refNo: payload.refNo || null,
      narration: payload.narration || null,
      amount: Number(payload.amount || 0),
      openingPayment: Number(payload.openingPayment || 0),
      preparedBy,
    });
  },

  async update(id, userId, payload) {
    const updateData = {};
    if (payload.entryType !== undefined) updateData.entryType = payload.entryType;
    if (payload.voucherNo !== undefined) updateData.voucherNo = payload.voucherNo;
    if (payload.date !== undefined) {
      const d = parseDateInput(payload.date);
      if (!d) throw new AppError("Invalid voucher date", 400);
      updateData.date = d;
    }
    if (payload.cashBookId !== undefined) updateData.cashBookId = payload.cashBookId || null;
    if (payload.cashBookName !== undefined) updateData.cashBookName = payload.cashBookName;
    if (payload.partyId !== undefined) updateData.partyId = payload.partyId || null;
    if (payload.partyName !== undefined) updateData.partyName = payload.partyName;
    if (payload.accountCode !== undefined) updateData.accountCode = payload.accountCode || null;
    if (payload.outstandingBalance !== undefined) {
      updateData.outstandingBalance = Number(payload.outstandingBalance || 0);
    }
    if (payload.address !== undefined) updateData.address = payload.address || null;
    if (payload.groupName !== undefined) updateData.groupName = payload.groupName || null;
    if (payload.refNo !== undefined) updateData.refNo = payload.refNo || null;
    if (payload.narration !== undefined) updateData.narration = payload.narration || null;
    if (payload.amount !== undefined) updateData.amount = Number(payload.amount || 0);
    if (payload.openingPayment !== undefined) {
      updateData.openingPayment = Number(payload.openingPayment || 0);
    }
    if (payload.preparedBy !== undefined) updateData.preparedBy = payload.preparedBy || null;

    const updated = await cashVoucherRepository.update(id, userId, updateData);
    if (!updated) {
      throw new AppError("Cash voucher not found", 404);
    }
    return updated;
  },

  async remove(id, userId) {
    const deleted = await cashVoucherRepository.softDelete(id, userId);
    if (!deleted) {
      throw new AppError("Cash voucher not found", 404);
    }
    return deleted;
  },

  async exportToExcel(userId, query) {
    const vouchers = await cashVoucherRepository.findAllForExport(userId, query);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Cash Vouchers");

    sheet.columns = [
      { header: "No.", key: "no", width: 8 },
      { header: "Voucher No.", key: "voucherNo", width: 14 },
      { header: "Date", key: "date", width: 14 },
      { header: "Entry Type", key: "entryType", width: 18 },
      { header: "Cash Book", key: "cashBookName", width: 22 },
      { header: "Party", key: "partyName", width: 28 },
      { header: "Payment", key: "payment", width: 16 },
      { header: "Receipt", key: "receipt", width: 16 },
      { header: "Ref No.", key: "refNo", width: 18 },
      { header: "Narration", key: "narration", width: 32 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };

    vouchers.forEach((v, idx) => {
      const isReceipt = v.entryType === "Receipt" || v.entryType === "Advance Receipt";
      const d = v.date ? new Date(v.date) : null;
      const dateStr = d
        ? `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`
        : "";
      sheet.addRow({
        no: idx + 1,
        voucherNo: v.voucherNo,
        date: dateStr,
        entryType: v.entryType,
        cashBookName: v.cashBookName,
        partyName: v.partyName,
        payment: isReceipt ? 0 : Number(v.amount || 0),
        receipt: isReceipt ? Number(v.amount || 0) : 0,
        refNo: v.refNo || "",
        narration: v.narration || "",
      });
    });

    return workbook.xlsx.writeBuffer();
  },
};
