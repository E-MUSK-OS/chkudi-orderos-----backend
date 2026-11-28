import ExcelJS from "exceljs";
import prisma from "../config/prisma.js";
import { journalVoucherRepository } from "../repositories/journalVoucher.repository.js";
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

async function resolvePartyId(partyId, userId) {
  if (!partyId) return null;
  const exists = await prisma.party.findFirst({
    where: { id: partyId, userId },
    select: { id: true },
  });
  return exists ? exists.id : null;
}

export const journalVoucherService = {
  async list(userId, query) {
    return journalVoucherRepository.findManyPaginated(userId, query);
  },

  async getById(id, userId) {
    const voucher = await journalVoucherRepository.findById(id, userId);
    if (!voucher) {
      throw new AppError("Journal voucher not found", 404);
    }
    return voucher;
  },

  async getNextVoucherNo(userId) {
    const nextVoucherNo = await journalVoucherRepository.getNextVoucherNo(userId);
    return { nextVoucherNo };
  },

  async create(userId, payload, currentUser) {
    const date = parseDateInput(payload.date);
    if (!date) throw new AppError("Invalid voucher date", 400);

    const voucherNo =
      payload.voucherNo || (await journalVoucherRepository.getNextVoucherNo(userId));

    const [creditAccountId, debitAccountId] = await Promise.all([
      resolvePartyId(payload.creditAccountId, userId),
      resolvePartyId(payload.debitAccountId, userId),
    ]);

    return journalVoucherRepository.create({
      userId,
      voucherNo,
      date,
      creditAccountId,
      creditAccountName: payload.creditAccountName,
      debitAccountId,
      debitAccountName: payload.debitAccountName,
      amount: Number(payload.amount || 0),
      narration: payload.narration || null,
      refNo: payload.refNo || null,
      preparedBy: payload.preparedBy || currentUser?.fullName || currentUser?.email || "",
    });
  },

  async update(id, userId, payload) {
    const updateData = { ...payload };
    if (payload.date !== undefined) {
      const d = parseDateInput(payload.date);
      if (!d) throw new AppError("Invalid voucher date", 400);
      updateData.date = d;
    }
    if (payload.creditAccountId !== undefined) {
      updateData.creditAccountId = await resolvePartyId(payload.creditAccountId, userId);
    }
    if (payload.debitAccountId !== undefined) {
      updateData.debitAccountId = await resolvePartyId(payload.debitAccountId, userId);
    }

    const updated = await journalVoucherRepository.update(id, userId, updateData);
    if (!updated) {
      throw new AppError("Journal voucher not found", 404);
    }
    return updated;
  },

  async remove(id, userId) {
    const deleted = await journalVoucherRepository.softDelete(id, userId);
    if (!deleted) {
      throw new AppError("Journal voucher not found", 404);
    }
    return deleted;
  },

  async exportExcel(userId, query) {
    const items = await journalVoucherRepository.findAllForExport(userId, query);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Journal Vouchers");

    sheet.columns = [
      { header: "No.", key: "no", width: 8 },
      { header: "J. Voucher No.", key: "voucherNo", width: 16 },
      { header: "Date", key: "date", width: 14 },
      { header: "Credit Account Name", key: "creditAccountName", width: 28 },
      { header: "Debit Account Name", key: "debitAccountName", width: 28 },
      { header: "Narration", key: "narration", width: 32 },
      { header: "Ref No", key: "refNo", width: 18 },
      { header: "Amount", key: "amount", width: 16 },
      { header: "Prepared By", key: "preparedBy", width: 18 },
    ];

    items.forEach((item, idx) => {
      const d = item.date ? new Date(item.date) : null;
      const dateStr = d
        ? `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`
        : "";
      sheet.addRow({
        no: idx + 1,
        voucherNo: item.voucherNo,
        date: dateStr,
        creditAccountName: item.creditAccountName,
        debitAccountName: item.debitAccountName,
        narration: item.narration || "",
        refNo: item.refNo || "",
        amount: item.amount,
        preparedBy: item.preparedBy || "",
      });
    });

    sheet.getRow(1).font = { bold: true };
    return workbook.xlsx.writeBuffer();
  },
};
