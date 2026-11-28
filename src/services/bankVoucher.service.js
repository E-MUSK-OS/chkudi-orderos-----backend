import * as XLSX from "xlsx";
import ExcelJS from "exceljs";
import prisma from "../config/prisma.js";
import { bankVoucherRepository } from "../repositories/bankVoucher.repository.js";
import { AppError } from "../utils/AppError.js";

function parseDateInput(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const str = String(val).trim();
  // Support DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatBankBookLabel(bankName, accountNumber, fallbackName) {
  const acc = (accountNumber || "").trim();
  const bank = (bankName || "").trim();
  if (bank && acc) {
    const initials = bank
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase())
      .join("")
      .slice(0, 4);
    const last4 = acc.slice(-4);
    return `${initials}-XXXXX${last4}`;
  }
  return fallbackName || bank || acc || "Bank Account";
}

export const bankVoucherService = {
  async list(userId, query) {
    return bankVoucherRepository.findManyPaginated(userId, query);
  },

  async getById(id, userId) {
    const voucher = await bankVoucherRepository.findById(id, userId);
    if (!voucher) {
      throw new AppError("Bank voucher not found", 404);
    }
    return voucher;
  },

  async getNextVoucherNo(userId, entryType = "Payment") {
    const nextNo = await bankVoucherRepository.getNextVoucherNo(userId, entryType);
    return { nextVoucherNo: nextNo };
  },

  async getBankBooks(userIds) {
    const { companies, bankParties } = await bankVoucherRepository.getBankBookSources(userIds);
    const books = [];
    const seen = new Set();

    for (const c of companies) {
      if (c.bankName || c.accountNumber) {
        const label =
          c.accountName?.trim() ||
          formatBankBookLabel(c.bankName, c.accountNumber, c.companyName);
        if (!seen.has(label.toLowerCase())) {
          seen.add(label.toLowerCase());
          books.push({
            id: `company_${c.id}`,
            label,
            bankName: c.bankName || c.companyName || "",
            accountNumber: c.accountNumber || "",
            branchName: c.branchName || "",
            ifscCode: c.ifscCode || "",
            source: "company",
          });
        }
      }
    }

    for (const p of bankParties) {
      const label =
        p.alias?.trim() ||
        formatBankBookLabel(p.bankName || p.partyName, p.accountNumber, p.partyName);
      if (!seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        books.push({
          id: `party_${p.id}`,
          label,
          bankName: p.bankName || p.partyName || "",
          accountNumber: p.accountNumber || "",
          source: "party",
        });
      }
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
      (await bankVoucherRepository.getNextVoucherNo(userId, payload.entryType));

    const transactionDate = payload.transactionDate
      ? parseDateInput(payload.transactionDate)
      : null;

    let validPartyId = payload.partyId || null;
    if (validPartyId) {
      const partyExists = await prisma.party.findFirst({
        where: { id: validPartyId, userId },
        select: { id: true },
      });
      if (!partyExists) validPartyId = null;
    }

    return bankVoucherRepository.create({
      userId,
      entryType: payload.entryType,
      voucherNo,
      date,
      bankBookId: payload.bankBookId || null,
      bankBookName: payload.bankBookName,
      partyId: validPartyId,
      partyName: payload.partyName,
      accountCode: payload.accountCode || null,
      outstandingBalance: Number(payload.outstandingBalance || 0),
      address: payload.address || null,
      groupName: payload.groupName || null,
      refNo: payload.refNo || null,
      narration: payload.narration || null,
      amount: Number(payload.amount || 0),
      openingPayment: Number(payload.openingPayment || 0),
      transactionType: payload.transactionType || null,
      transactionNo: payload.transactionNo || null,
      transactionDate,
      bankName: payload.bankName || null,
      beneficiary: payload.beneficiary || null,
      expenseOnTransaction: Number(payload.expenseOnTransaction || 0),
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
    if (payload.transactionDate !== undefined) {
      updateData.transactionDate = payload.transactionDate
        ? parseDateInput(payload.transactionDate)
        : null;
    }
    if (payload.partyId !== undefined && payload.partyId) {
      const partyExists = await prisma.party.findFirst({
        where: { id: payload.partyId, userId },
        select: { id: true },
      });
      if (!partyExists) updateData.partyId = null;
    }

    const updated = await bankVoucherRepository.update(id, userId, updateData);
    if (!updated) {
      throw new AppError("Bank voucher not found", 404);
    }
    return updated;
  },

  async remove(id, userId) {
    const deleted = await bankVoucherRepository.softDelete(id, userId);
    if (!deleted) {
      throw new AppError("Bank voucher not found", 404);
    }
    return deleted;
  },

  async uploadSalaryReport(userId, fileBuffer, { bankBookName, bankBookId, bankName }, currentUser) {
    if (!bankBookName) {
      throw new AppError("Bank Book is required", 400);
    }
    if (!fileBuffer) {
      throw new AppError("Excel file is required", 400);
    }

    const workbook = XLSX.read(fileBuffer, { type: "buffer" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new AppError("Excel file has no sheets", 400);
    }

    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: "" });
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new AppError("Excel file contains no rows", 400);
    }

    let nextVoucherNo = await bankVoucherRepository.getNextVoucherNo(userId, "Payment");
    const batchId = `SAL-${Date.now()}`;
    const preparedBy = currentUser?.fullName || currentUser?.email || "";

    const getField = (row, keys) => {
      for (const k of Object.keys(row)) {
        const norm = k.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        if (keys.includes(norm)) return row[k];
      }
      return undefined;
    };

    const recordsToCreate = [];
    for (const row of rows) {
      const partyNameRaw = getField(row, [
        "party",
        "partyname",
        "employeename",
        "employee",
        "name",
        "beneficiary",
        "beneficiaryname",
        "ledger",
      ]);
      const amountRaw = getField(row, [
        "amount",
        "netsalary",
        "salary",
        "payment",
        "payable",
        "total",
      ]);

      const partyName = String(partyNameRaw || "").trim();
      const amount = Number(String(amountRaw ?? "0").replace(/[^0-9.-]/g, ""));

      if (!partyName || Number.isNaN(amount) || amount <= 0) {
        continue;
      }

      const dateVal = parseDateInput(getField(row, ["date", "paymentdate", "voucherdate"])) || new Date();
      const transactionNo = String(
        getField(row, ["transactionno", "utr", "utrno", "chequeno", "refno", "reference"]) || ""
      ).trim() || null;
      const narration = String(
        getField(row, ["narration", "remarks", "note", "description"]) || "Salary Payment"
      ).trim();
      const accountCode = String(
        getField(row, ["accountcode", "empcode", "employeecode", "code"]) || ""
      ).trim() || null;

      recordsToCreate.push({
        userId,
        entryType: "Payment",
        voucherNo: nextVoucherNo++,
        date: dateVal,
        bankBookId: bankBookId || null,
        bankBookName,
        partyName,
        accountCode,
        amount,
        openingPayment: 0,
        transactionType: "NEFT",
        transactionNo,
        transactionDate: dateVal,
        bankName: bankName || bankBookName,
        beneficiary: partyName,
        narration,
        preparedBy,
        salaryReportBatchId: batchId,
      });
    }

    if (recordsToCreate.length === 0) {
      throw new AppError(
        "No valid salary rows found. Ensure columns include Employee/Party Name and Amount > 0.",
        400
      );
    }

    const created = await bankVoucherRepository.bulkCreateInTransaction(recordsToCreate);
    return {
      importedCount: created.length,
      batchId,
    };
  },

  async exportExcel(userId, query) {
    const items = await bankVoucherRepository.findAllForExport(userId, query);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Bank Vouchers");

    sheet.columns = [
      { header: "No.", key: "no", width: 8 },
      { header: "Voucher No.", key: "voucherNo", width: 14 },
      { header: "Date", key: "date", width: 14 },
      { header: "Entry Type", key: "entryType", width: 12 },
      { header: "Bank Book", key: "bankBookName", width: 20 },
      { header: "Party", key: "partyName", width: 28 },
      { header: "Cheque Details", key: "chequeDetails", width: 28 },
      { header: "Payment", key: "payment", width: 16 },
      { header: "Receipt", key: "receipt", width: 16 },
      { header: "Narration", key: "narration", width: 32 },
      { header: "Prepared By", key: "preparedBy", width: 18 },
    ];

    items.forEach((item, idx) => {
      const d = item.date ? new Date(item.date) : null;
      const dateStr = d
        ? `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`
        : "";
      const chequeDetails = [item.bankName, item.transactionNo].filter(Boolean).join("-");
      sheet.addRow({
        no: idx + 1,
        voucherNo: item.voucherNo,
        date: dateStr,
        entryType: item.entryType,
        bankBookName: item.bankBookName,
        partyName: item.partyName,
        chequeDetails,
        payment: item.entryType === "Payment" ? item.amount : 0,
        receipt: item.entryType === "Receipt" ? item.amount : 0,
        narration: item.narration || "",
        preparedBy: item.preparedBy || "",
      });
    });

    sheet.getRow(1).font = { bold: true };
    return workbook.xlsx.writeBuffer();
  },
};
