import prisma from "../config/prisma.js";

function parseDateRange(startDate, endDate) {
  const range = {};
  if (startDate) {
    const d = new Date(startDate);
    if (!isNaN(d.getTime())) range.gte = d;
  }
  if (endDate) {
    const d = new Date(endDate);
    if (!isNaN(d.getTime())) {
      d.setUTCHours(23, 59, 59, 999);
      range.lte = d;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
}

function formatDdMmYyyy(date) {
  const d = new Date(date);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

async function ensureRemunerationSalaryTable() {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "RemunerationSalaryReport" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "startDate" TIMESTAMP(3) NOT NULL,
      "endDate" TIMESTAMP(3) NOT NULL,
      "periodLabel" TEXT NOT NULL,
      "partiesCount" INTEGER NOT NULL DEFAULT 0,
      "remunerationEarning" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "salariedEarning" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remunerationDeduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "salariedDeduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remunerationNetSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "salariedNetSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remunerationAdvance" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "salariedAdvance" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remunerationNetPayable" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "salariedNetPayable" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "items" JSONB DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RemunerationSalaryReport_pkey" PRIMARY KEY ("id")
    );
  `);
}

export const getRemunerationSalaryReportRepo = async (userId, filters = {}) => {
  const { mode = "", search = "", status = "All", startDate = "", endDate = "", page = 1, limit = 20 } = filters;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));

  if (mode === "runs") {
    await ensureRemunerationSalaryTable();
    const q = String(search || "").trim().toLowerCase();
    const statusFilter = String(status || "All").trim();

    const allRuns = await prisma.$queryRawUnsafe(
      `SELECT "id", "startDate", "endDate", "periodLabel", "partiesCount",
              "remunerationEarning", "salariedEarning",
              "remunerationDeduction", "salariedDeduction",
              "remunerationNetSalary", "salariedNetSalary",
              "remunerationAdvance", "salariedAdvance",
              "remunerationNetPayable", "salariedNetPayable",
              "status", "items", "createdAt", "updatedAt"
       FROM "RemunerationSalaryReport"
       WHERE "userId" = $1
       ORDER BY "startDate" DESC, "createdAt" DESC`,
      userId
    );

    const filtered = allRuns.filter((r) => {
      if (statusFilter && statusFilter !== "All" && r.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.periodLabel || ""} ${r.status || ""} ${r.partiesCount || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const rows = filtered.slice((pageNum - 1) * limitNum, pageNum * limitNum);
    return { rows, total, page: pageNum, limit: limitNum };
  }

  if (mode === "generate") {
    if (!startDate || !endDate) {
      const err = new Error("Please select both start date and end date.");
      err.status = 400;
      throw err;
    }
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T23:59:59.999Z`);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      const err = new Error("Invalid date range.");
      err.status = 400;
      throw err;
    }

    const periodLabel = `${formatDdMmYyyy(start)} - ${formatDdMmYyyy(end)}`;
    const periodDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000));

    const [employees, bankAdvances, cashAdvances] = await Promise.all([
      prisma.employee.findMany({
        where: { userId, isActive: true },
        include: {
          absentRecords: {
            orderBy: { monthIndex: "desc" },
          },
        },
        orderBy: { fullName: "asc" },
      }),
      prisma.bankVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: "Advanced Payment",
          date: { gte: start, lte: end },
        },
        select: { partyName: true, amount: true },
      }),
      prisma.cashVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: "Advanced Payment",
          date: { gte: start, lte: end },
        },
        select: { partyName: true, amount: true },
      }),
    ]);

    const advanceByName = new Map();
    for (const v of [...bankAdvances, ...cashAdvances]) {
      const key = String(v.partyName || "").trim().toLowerCase();
      if (!key) continue;
      advanceByName.set(key, (advanceByName.get(key) || 0) + Number(v.amount || 0));
    }

    const items = employees.map((emp) => {
      const rawType = String(emp.salaryType || "Salaried").trim().toLowerCase();
      const type = !rawType || rawType === "salaried" ? "salaried" : "remuneration";
      const workingDays = Number(emp.workingDays || 30) || 30;
      const prorate = periodDays >= 28 ? 1 : Math.min(1, periodDays / workingDays);

      const basicFull = Number(emp.basicSalary || 0);
      const allowancesFull =
        Number(emp.transportAllowance || 0) + Number(emp.medicalAllowance || 0);

      const matchingAbsent =
        emp.absentRecords.find(
          (rec) =>
            rec.periodStartDate &&
            rec.periodEndDate &&
            new Date(rec.periodStartDate) <= end &&
            new Date(rec.periodEndDate) >= start
        ) || emp.absentRecords[0];

      const absentHrs = Number(matchingAbsent?.absentHours || 0);
      const otHrs = Number(matchingAbsent?.overtimeHours || 0);
      const totalHours = Number(emp.totalHours || 248) || 248;
      const hourlyRate = Number(emp.wageRate || 0) || (basicFull > 0 ? basicFull / totalHours : 0);
      const otRate = Number(emp.otRatePerHour || 0) || hourlyRate;

      const otPay = Math.round(otHrs * otRate * 100) / 100;
      const earning = Math.round(((basicFull + allowancesFull) * prorate + otPay) * 100) / 100;
      const deduction = Math.round(absentHrs * hourlyRate * 100) / 100;
      const netSalary = Math.max(0, Math.round((earning - deduction) * 100) / 100);
      const advancePayment =
        Math.round((advanceByName.get(String(emp.fullName || "").trim().toLowerCase()) || 0) * 100) / 100;
      const netPayable = Math.max(0, Math.round((netSalary - advancePayment) * 100) / 100);

      return {
        id: emp.id,
        employeeId: emp.employeeId,
        fullName: emp.fullName,
        department: emp.department,
        designation: emp.designation,
        workerProcess: emp.workerProcess || "",
        salaryType: emp.salaryType || "Salaried",
        type,
        earning,
        deduction,
        netSalary,
        advancePayment,
        netPayable,
        bankName: emp.bankName || "",
        accountNumber: emp.accountNumber || "",
        ifscCode: emp.ifscCode || "",
        accountHolderName: emp.accountHolderName || emp.fullName,
        salariedBreakdown: {
          regularHours: Math.round(totalHours * prorate * 100) / 100,
          hourlyRate: Math.round(hourlyRate * 100) / 100,
          regularPay: Math.round((basicFull + allowancesFull) * prorate * 100) / 100,
          otHours: otHrs,
          otRate: Math.round(otRate * 100) / 100,
          otPay,
          absentHours: absentHrs,
        },
        entries: [
          {
            date: formatDdMmYyyy(end),
            lotNo: periodLabel,
            sku: emp.designation || emp.salaryType || "Salary",
            department: emp.department || "-",
            processName: emp.workerProcess || "Basic + Allowances",
            qty: periodDays,
            unit: "DAYS",
            rate:
              periodDays > 0
                ? Math.round((((basicFull + allowancesFull) * prorate) / periodDays) * 100) / 100
                : 0,
            amount: Math.round((basicFull + allowancesFull) * prorate * 100) / 100,
          },
          ...(otPay > 0
            ? [
                {
                  date: formatDdMmYyyy(end),
                  lotNo: periodLabel,
                  sku: "Overtime Pay",
                  department: emp.department || "-",
                  processName: "Overtime",
                  qty: otHrs,
                  unit: "HRS",
                  rate: Math.round(otRate * 100) / 100,
                  amount: otPay,
                },
              ]
            : []),
        ],
      };
    });

    const sumBy = (arr, field) =>
      Math.round(arr.reduce((s, r) => s + Number(r[field] || 0), 0) * 100) / 100;
    const remItems = items.filter((i) => i.type === "remuneration");
    const salItems = items.filter((i) => i.type === "salaried");

    const summary = {
      startDate,
      endDate,
      periodLabel,
      partiesCount: items.length,
      remunerationEarning: sumBy(remItems, "earning"),
      salariedEarning: sumBy(salItems, "earning"),
      remunerationDeduction: sumBy(remItems, "deduction"),
      salariedDeduction: sumBy(salItems, "deduction"),
      remunerationNetSalary: sumBy(remItems, "netSalary"),
      salariedNetSalary: sumBy(salItems, "netSalary"),
      remunerationAdvance: sumBy(remItems, "advancePayment"),
      salariedAdvance: sumBy(salItems, "advancePayment"),
      remunerationNetPayable: sumBy(remItems, "netPayable"),
      salariedNetPayable: sumBy(salItems, "netPayable"),
    };

    return { summary, items };
  }

  const q = String(search || "").trim();

  const where = { userId };
  if (status && status !== "All") {
    where.department = status;
  }
  if (q) {
    where.OR = [
      { fullName: { contains: q, mode: "insensitive" } },
      { employeeId: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
      { designation: { contains: q, mode: "insensitive" } },
    ];
  }

  const allEmployees = await prisma.employee.findMany({
    where,
    include: {
      absentRecords: {
        orderBy: { monthIndex: "desc" },
        take: 1,
      },
    },
    orderBy: { fullName: "asc" },
  });

  const mapped = allEmployees.map((emp) => {
    const basic = Number(emp.basicSalary || 0);
    const allowances = Number(emp.transportAllowance || 0) + Number(emp.medicalAllowance || 0);
    const latestRec = emp.absentRecords?.[0];
    const absentHrs = Number(latestRec?.absentHours || 0);
    const otHrs = Number(latestRec?.overtimeHours || 0);
    const totalHours = Number(emp.totalHours || 248) || 248;
    const hourlyRate = Number(emp.wageRate || 0) || (basic > 0 ? basic / totalHours : 0);
    const otRate = Number(emp.otRatePerHour || 0) || hourlyRate;
    const deduction = Math.round(absentHrs * hourlyRate * 100) / 100;
    const otPay = Math.round(otHrs * otRate * 100) / 100;
    const netPayable = Math.max(0, Math.round((basic + allowances + otPay - deduction) * 100) / 100);

    return {
      id: emp.id,
      employeeId: emp.employeeId,
      fullName: emp.fullName,
      department: emp.department,
      designation: emp.designation,
      basicSalary: basic,
      allowances,
      absentHours: absentHrs,
      overtimeHours: otHrs,
      deduction,
      otPay,
      netPayable,
      status: emp.isActive ? "Active" : "Inactive",
    };
  });

  const total = mapped.length;
  const rows = mapped.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  const totalBasic = mapped.reduce((s, r) => s + r.basicSalary, 0);
  const totalDeduction = mapped.reduce((s, r) => s + r.deduction, 0);
  const totalNetPayable = mapped.reduce((s, r) => s + r.netPayable, 0);

  return {
    kpis: {
      totalEmployees: total,
      totalBasic,
      totalDeduction,
      totalNetPayable,
    },
    rows,
    total,
    page: pageNum,
    limit: limitNum,
  };
};

export const saveRemunerationSalaryReportRepo = async (userId, payload = {}) => {
  await ensureRemunerationSalaryTable();
  const {
    startDate,
    endDate,
    periodLabel,
    partiesCount = 0,
    remunerationEarning = 0,
    salariedEarning = 0,
    remunerationDeduction = 0,
    salariedDeduction = 0,
    remunerationNetSalary = 0,
    salariedNetSalary = 0,
    remunerationAdvance = 0,
    salariedAdvance = 0,
    remunerationNetPayable = 0,
    salariedNetPayable = 0,
    items = [],
  } = payload;

  if (!startDate || !endDate || !periodLabel) {
    const err = new Error("Missing period details.");
    err.status = 400;
    throw err;
  }

  const id = `rsr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "RemunerationSalaryReport" (
      "id", "userId", "startDate", "endDate", "periodLabel", "partiesCount",
      "remunerationEarning", "salariedEarning",
      "remunerationDeduction", "salariedDeduction",
      "remunerationNetSalary", "salariedNetSalary",
      "remunerationAdvance", "salariedAdvance",
      "remunerationNetPayable", "salariedNetPayable",
      "status", "items", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3::timestamp, $4::timestamp, $5, $6,
      $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
      'Pending', $17::jsonb, NOW(), NOW()
    )`,
    id,
    userId,
    new Date(startDate).toISOString(),
    new Date(endDate).toISOString(),
    String(periodLabel),
    Number(partiesCount || 0),
    Number(remunerationEarning || 0),
    Number(salariedEarning || 0),
    Number(remunerationDeduction || 0),
    Number(salariedDeduction || 0),
    Number(remunerationNetSalary || 0),
    Number(salariedNetSalary || 0),
    Number(remunerationAdvance || 0),
    Number(salariedAdvance || 0),
    Number(remunerationNetPayable || 0),
    Number(salariedNetPayable || 0),
    JSON.stringify(Array.isArray(items) ? items : [])
  );

  const [created] = await prisma.$queryRawUnsafe(
    `SELECT * FROM "RemunerationSalaryReport" WHERE "id" = $1`,
    id
  );
  return created;
};

export const updateRemunerationSalaryStatusRepo = async (userId, id, status) => {
  await ensureRemunerationSalaryTable();
  const nextStatus = status === "Confirmed" ? "Confirmed" : "Pending";
  await prisma.$executeRawUnsafe(
    `UPDATE "RemunerationSalaryReport"
     SET "status" = $1, "updatedAt" = NOW()
     WHERE "id" = $2 AND "userId" = $3`,
    nextStatus,
    id,
    userId
  );
  const [updated] = await prisma.$queryRawUnsafe(
    `SELECT * FROM "RemunerationSalaryReport" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return updated || null;
};

export const deleteRemunerationSalaryReportRepo = async (userId, id) => {
  await ensureRemunerationSalaryTable();
  await prisma.$executeRawUnsafe(
    `DELETE FROM "RemunerationSalaryReport" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};

export const getRemunerationSalaryRunByIdRepo = async (userId, id) => {
  await ensureRemunerationSalaryTable();
  const [row] = await prisma.$queryRawUnsafe(
    `SELECT "id", "startDate", "endDate", "periodLabel", "partiesCount",
            "remunerationEarning", "salariedEarning",
            "remunerationDeduction", "salariedDeduction",
            "remunerationNetSalary", "salariedNetSalary",
            "remunerationAdvance", "salariedAdvance",
            "remunerationNetPayable", "salariedNetPayable",
            "status", "items", "createdAt", "updatedAt"
     FROM "RemunerationSalaryReport"
     WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (!row) {
    const err = new Error("Salary report not found.");
    err.status = 404;
    throw err;
  }
  return row;
};

export const getTallyExportReportRepo = async (userId, filters = {}) => {
  const {
    reportKey = "",
    search = "",
    status = "All",
    startDate = "",
    endDate = "",
    page = 1,
    limit = 50,
  } = filters;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(500, Math.max(1, Number(limit) || 50));
  const q = String(search || "").trim().toLowerCase();
  const dateRange = parseDateRange(startDate, endDate);

  const key = String(reportKey || "").trim();
  const needSales = !key || key === "sales_invoice" || key === "bank_voucher";
  const needProdPurch = !key || key === "purchase_expenses_service" || key === "bank_voucher";
  const needMatPurch = !key || key === "material_purchase" || key === "bank_voucher";
  const needAllNotes = !key;

  const [salesInvs, prodPurchInvs, matPurchInvs, salesCns, prodDns, matDns] = await Promise.all([
    needSales
      ? prisma.salesInvoice.findMany({
          where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
          select: {
            id: true,
            invoiceNo: true,
            invoiceDate: true,
            billingPartyName: true,
            partyGstn: true,
            amountBeforeTax: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
            receivedAmount: true,
            bankName: true,
            receiptMode: true,
          },
        })
      : [],
    needProdPurch
      ? prisma.purchaseInvoice.findMany({
          where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
          select: {
            id: true,
            invoiceNo: true,
            invoiceDate: true,
            billingPartyName: true,
            partyGstn: true,
            amountBeforeTax: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
            receivedAmount: true,
            bankName: true,
            receiptMode: true,
          },
        })
      : [],
    needMatPurch
      ? prisma.materialPurchaseInvoice.findMany({
          where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
          select: {
            id: true,
            invoiceNo: true,
            invoiceDate: true,
            supplierName: true,
            beforeTaxAmount: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
            paidAmount: true,
            paymentStatus: true,
          },
        })
      : [],
    needAllNotes || key === "sales_invoice"
      ? prisma.salesCreditNote.findMany({
          where: { userId, ...(dateRange ? { creditNoteDate: dateRange } : {}) },
          select: {
            id: true,
            creditNoteNo: true,
            creditNoteDate: true,
            billingPartyName: true,
            partyGstn: true,
            amountBeforeTax: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
          },
        })
      : [],
    needAllNotes || key === "purchase_expenses_service"
      ? prisma.purchaseDebitNote.findMany({
          where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
          select: {
            id: true,
            debitNoteNo: true,
            debitNoteDate: true,
            billingPartyName: true,
            partyGstn: true,
            amountBeforeTax: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
          },
        })
      : [],
    needAllNotes || key === "material_purchase"
      ? prisma.materialPurchaseDebitNote.findMany({
          where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
          select: {
            id: true,
            debitNoteNo: true,
            debitNoteDate: true,
            supplierName: true,
            beforeTaxAmount: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
            netAmount: true,
          },
        })
      : [],
  ]);

  let vouchers = [];
  if (key === "bank_voucher") {
    vouchers = [
      ...salesInvs
        .filter((v) => Number(v.receivedAmount || 0) > 0 || v.bankName || v.receiptMode)
        .map((v) => ({
          id: `bv_si_${v.id}`,
          date: v.invoiceDate,
          voucherType: "Receipt",
          voucherNo: v.invoiceNo,
          partyName: v.billingPartyName,
          gstin: v.partyGstn || "-",
          bankOrMode: v.bankName || v.receiptMode || "Bank",
          taxableAmount: Number(v.amountBeforeTax || 0),
          cgst: Number(v.cgstAmount || 0),
          sgst: Number(v.sgstAmount || 0),
          igst: Number(v.igstAmount || 0),
          totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
          netAmount: Number(v.receivedAmount || v.netAmount || 0),
        })),
      ...prodPurchInvs
        .filter((v) => Number(v.receivedAmount || 0) > 0 || v.bankName || v.receiptMode)
        .map((v) => ({
          id: `bv_pi_${v.id}`,
          date: v.invoiceDate,
          voucherType: "Payment",
          voucherNo: v.invoiceNo,
          partyName: v.billingPartyName,
          gstin: v.partyGstn || "-",
          bankOrMode: v.bankName || v.receiptMode || "Bank",
          taxableAmount: Number(v.amountBeforeTax || 0),
          cgst: Number(v.cgstAmount || 0),
          sgst: Number(v.sgstAmount || 0),
          igst: Number(v.igstAmount || 0),
          totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
          netAmount: Number(v.receivedAmount || v.netAmount || 0),
        })),
      ...matPurchInvs
        .filter((v) => Number(v.paidAmount || 0) > 0 || v.paymentStatus === "Paid")
        .map((v) => ({
          id: `bv_mpi_${v.id}`,
          date: v.invoiceDate,
          voucherType: "Payment",
          voucherNo: v.invoiceNo,
          partyName: v.supplierName,
          gstin: "-",
          bankOrMode: v.paymentStatus || "Bank",
          taxableAmount: Number(v.beforeTaxAmount || 0),
          cgst: Number(v.cgstAmount || 0),
          sgst: Number(v.sgstAmount || 0),
          igst: Number(v.igstAmount || 0),
          totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
          netAmount: Number(v.paidAmount || v.netAmount || 0),
        })),
    ];
  } else {
    vouchers = [
      ...salesInvs.map((v) => ({
        id: `si_${v.id}`,
        date: v.invoiceDate,
        voucherType: "Sales",
        voucherNo: v.invoiceNo,
        partyName: v.billingPartyName,
        gstin: v.partyGstn || "-",
        taxableAmount: Number(v.amountBeforeTax || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
      ...prodPurchInvs.map((v) => ({
        id: `pi_${v.id}`,
        date: v.invoiceDate,
        voucherType: "Purchase",
        voucherNo: v.invoiceNo,
        partyName: v.billingPartyName,
        gstin: v.partyGstn || "-",
        taxableAmount: Number(v.amountBeforeTax || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
      ...matPurchInvs.map((v) => ({
        id: `mpi_${v.id}`,
        date: v.invoiceDate,
        voucherType: "Material Purchase",
        voucherNo: v.invoiceNo,
        partyName: v.supplierName,
        gstin: "-",
        taxableAmount: Number(v.beforeTaxAmount || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
      ...salesCns.map((v) => ({
        id: `scn_${v.id}`,
        date: v.creditNoteDate,
        voucherType: "Credit Note",
        voucherNo: v.creditNoteNo,
        partyName: v.billingPartyName,
        gstin: v.partyGstn || "-",
        taxableAmount: Number(v.amountBeforeTax || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
      ...prodDns.map((v) => ({
        id: `pdn_${v.id}`,
        date: v.debitNoteDate,
        voucherType: "Debit Note",
        voucherNo: v.debitNoteNo,
        partyName: v.billingPartyName,
        gstin: v.partyGstn || "-",
        taxableAmount: Number(v.amountBeforeTax || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
      ...matDns.map((v) => ({
        id: `mdn_${v.id}`,
        date: v.debitNoteDate,
        voucherType: "Material Debit Note",
        voucherNo: v.debitNoteNo,
        partyName: v.supplierName,
        gstin: "-",
        taxableAmount: Number(v.beforeTaxAmount || 0),
        cgst: Number(v.cgstAmount || 0),
        sgst: Number(v.sgstAmount || 0),
        igst: Number(v.igstAmount || 0),
        totalGst: Number(v.cgstAmount || 0) + Number(v.sgstAmount || 0) + Number(v.igstAmount || 0),
        netAmount: Number(v.netAmount || 0),
      })),
    ];
  }

  if (status && status !== "All") {
    vouchers = vouchers.filter((v) => v.voucherType.toLowerCase() === status.toLowerCase());
  }
  if (q) {
    vouchers = vouchers.filter(
      (v) =>
        v.voucherNo.toLowerCase().includes(q) ||
        v.partyName.toLowerCase().includes(q) ||
        v.voucherType.toLowerCase().includes(q)
    );
  }

  vouchers.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const total = vouchers.length;
  const rows = vouchers.slice((pageNum - 1) * limitNum, pageNum * limitNum);
  const totalTaxable = vouchers.reduce((s, v) => s + v.taxableAmount, 0);
  const totalGst = vouchers.reduce((s, v) => s + v.totalGst, 0);
  const totalNet = vouchers.reduce((s, v) => s + v.netAmount, 0);

  return {
    kpis: {
      totalVouchers: total,
      totalTaxable,
      totalGst,
      totalNet,
    },
    rows,
    total,
    page: pageNum,
    limit: limitNum,
  };
};

export const getProfitLossReportRepo = async (userId, filters = {}) => {
  const {
    startDate = "",
    endDate = "",
    category = "",
    masterSku = "",
    productSku = "",
    missingCost = "All",
    page = 1,
    limit = 20,
  } = filters;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const dateRange = parseDateRange(startDate, endDate);

  const [soldItems, variants, avgPurchaseRates] = await Promise.all([
    prisma.salesInvoiceItem.findMany({
      where: {
        invoice: {
          userId,
          ...(dateRange ? { invoiceDate: dateRange } : {}),
        },
      },
      select: {
        sku: true,
        particular: true,
        quantity: true,
        rate: true,
        taxableAmount: true,
        total: true,
      },
    }),
    prisma.productVariant.findMany({
      where: { product: { userId } },
      select: {
        variantSku: true,
        cost: true,
        imageUrl: true,
        imgfileurl: true,
        product: {
          select: {
            masterSku: true,
            category: true,
            productCost: true,
            imageUrl: true,
            imgfileurl: true,
          },
        },
      },
    }),
    prisma.purchaseInvoiceItem.groupBy({
      by: ["sku"],
      where: { invoice: { userId } },
      _avg: { rate: true },
    }),
  ]);

  const variantMeta = new Map();
  const categorySet = new Set();
  const masterSkuSet = new Set();
  const productSkuSet = new Set();

  for (const v of variants) {
    const key = (v.variantSku || "").toLowerCase();
    const cat = v.product?.category || "Uncategorized";
    const mSku = v.product?.masterSku || "-";
    if (cat) categorySet.add(cat);
    if (mSku && mSku !== "-") masterSkuSet.add(mSku);
    if (v.variantSku) productSkuSet.add(v.variantSku);

    const costVal = Number(v.cost || 0) > 0 ? Number(v.cost) : Number(v.product?.productCost || 0);
    variantMeta.set(key, {
      masterSku: mSku,
      category: cat,
      cost: costVal,
      imageUrl: v.imageUrl || v.imgfileurl || v.product?.imageUrl || v.product?.imgfileurl || null,
    });
  }

  const purchaseAvgMap = new Map();
  for (const p of avgPurchaseRates) {
    if (p.sku) purchaseAvgMap.set(p.sku.toLowerCase(), Number(p._avg?.rate || 0));
  }

  const grouped = new Map();
  for (const it of soldItems) {
    const skuKey = (it.sku || it.particular || "Unknown").trim();
    const lower = skuKey.toLowerCase();
    const meta = variantMeta.get(lower);
    const qty = Number(it.quantity || 0);
    const salesAmt = Number(it.taxableAmount || it.total || qty * Number(it.rate || 0) || 0);

    if (!grouped.has(lower)) {
      const mSku = meta?.masterSku || skuKey;
      const cat = meta?.category || "Uncategorized";
      const unitCost =
        meta && meta.cost > 0 ? meta.cost : Number(purchaseAvgMap.get(lower) || 0);

      if (cat) categorySet.add(cat);
      if (mSku) masterSkuSet.add(mSku);
      productSkuSet.add(skuKey);

      grouped.set(lower, {
        id: lower,
        productSku: skuKey,
        masterSku: mSku,
        category: cat,
        imageUrl: meta?.imageUrl || null,
        units: 0,
        salesAmount: 0,
        avgCost: unitCost,
      });
    }

    const row = grouped.get(lower);
    row.units += qty;
    row.salesAmount += salesAmt;
  }

  let allRows = Array.from(grouped.values()).map((r) => {
    const units = r.units;
    const salesAmount = Math.round(r.salesAmount * 100) / 100;
    const avgSalesRate = units > 0 ? Math.round((salesAmount / units) * 100) / 100 : 0;
    const avgCost = Math.round(Number(r.avgCost || 0) * 100) / 100;
    const costAmount = Math.round(units * avgCost * 100) / 100;
    const plAmount = Math.round((salesAmount - costAmount) * 100) / 100;
    const plPercent = salesAmount > 0 ? Math.round((plAmount / salesAmount) * 10000) / 100 : 0;
    const plPerPcs = units > 0 ? Math.round((plAmount / units) * 100) / 100 : 0;
    return {
      ...r,
      avgSalesRate,
      salesAmount,
      avgCost,
      costAmount,
      plAmount,
      plPercent,
      plPerPcs,
      missingCost: avgCost <= 0,
    };
  });

  if (category && category !== "All") {
    allRows = allRows.filter((r) => r.category.toLowerCase() === category.toLowerCase());
  }
  if (masterSku && masterSku !== "All") {
    allRows = allRows.filter((r) => r.masterSku.toLowerCase() === masterSku.toLowerCase());
  }
  if (productSku && productSku !== "All") {
    allRows = allRows.filter((r) => r.productSku.toLowerCase() === productSku.toLowerCase());
  }
  if (missingCost === "MissingCost" || missingCost === "Yes") {
    allRows = allRows.filter((r) => r.missingCost);
  } else if (missingCost === "WithCost" || missingCost === "No") {
    allRows = allRows.filter((r) => !r.missingCost);
  }

  allRows.sort((a, b) => b.salesAmount - a.salesAmount);

  const total = allRows.length;
  const rows = allRows.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  const totalUnits = allRows.reduce((s, r) => s + r.units, 0);
  const totalSalesAmount = Math.round(allRows.reduce((s, r) => s + r.salesAmount, 0) * 100) / 100;
  const totalCostAmount = Math.round(allRows.reduce((s, r) => s + r.costAmount, 0) * 100) / 100;
  const totalPlAmount = Math.round((totalSalesAmount - totalCostAmount) * 100) / 100;
  const totalPlPercent =
    totalSalesAmount > 0 ? Math.round((totalPlAmount / totalSalesAmount) * 10000) / 100 : 0;
  const totalPlPerPcs = totalUnits > 0 ? Math.round((totalPlAmount / totalUnits) * 100) / 100 : 0;

  return {
    filterOptions: {
      categories: Array.from(categorySet).sort(),
      masterSkus: Array.from(masterSkuSet).sort(),
      productSkus: Array.from(productSkuSet).sort(),
    },
    summary: {
      totalUnits,
      totalSalesAmount,
      totalCostAmount,
      totalPlAmount,
      totalPlPercent,
      totalPlPerPcs,
    },
    kpis: {
      totalUnits,
      totalSalesAmount,
      totalCostAmount,
      totalPlAmount,
      totalPlPercent,
    },
    rows,
    total,
    page: pageNum,
    limit: limitNum,
  };
};

export const getPurchaseAccountReportRepo = async (userId, filters = {}) => {
  const {
    reportKey = "purchase-summary",
    search = "",
    status = "All",
    startDate = "",
    endDate = "",
    party = "",
    sku = "",
    groupBy = "month-sku",
  } = filters;
  const q = String(search || "").trim().toLowerCase();
  const dateRange = parseDateRange(startDate, endDate);

  if (reportKey === "purchase-summary") {
    const [prodInvs, matInvs, prodDns, matDns, allParties] = await Promise.all([
      prisma.purchaseInvoice.findMany({
        where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
        select: {
          id: true,
          invoiceDate: true,
          billingPartyName: true,
          items: {
            select: {
              sku: true,
              particular: true,
              quantity: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { invoiceDate: "asc" },
      }),
      prisma.materialPurchaseInvoice.findMany({
        where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
        select: {
          id: true,
          invoiceDate: true,
          supplierName: true,
          items: {
            select: {
              sku: true,
              qty: true,
              unit: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { invoiceDate: "asc" },
      }),
      prisma.purchaseDebitNote.findMany({
        where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
        select: {
          id: true,
          debitNoteDate: true,
          billingPartyName: true,
          items: {
            select: {
              sku: true,
              particular: true,
              quantity: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { debitNoteDate: "asc" },
      }),
      prisma.materialPurchaseDebitNote.findMany({
        where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
        select: {
          id: true,
          debitNoteDate: true,
          supplierName: true,
          items: {
            select: {
              sku: true,
              qty: true,
              unit: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { debitNoteDate: "asc" },
      }),
      prisma.party.findMany({
        where: { userId },
        select: { partyName: true },
      }),
    ]);

    const partySet = new Set();
    for (const p of allParties) {
      const name = String(p.partyName || "").trim();
      if (name) partySet.add(name);
    }
    for (const inv of prodInvs) {
      if (inv.billingPartyName) partySet.add(inv.billingPartyName.trim());
    }
    for (const inv of matInvs) {
      if (inv.supplierName) partySet.add(inv.supplierName.trim());
    }
    for (const dn of prodDns) {
      if (dn.billingPartyName) partySet.add(dn.billingPartyName.trim());
    }
    for (const dn of matDns) {
      if (dn.supplierName) partySet.add(dn.supplierName.trim());
    }
    const partyOptions = Array.from(partySet).sort((a, b) => a.localeCompare(b));

    const partyFilter = String(party || "").trim().toLowerCase();
    const skuFilter = String(sku || search || "").trim().toLowerCase();
    const isSkuOnly = groupBy === "sku";
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const fmtMonth = (dt) => {
      const d = new Date(dt);
      if (isNaN(d.getTime())) return { monthKey: "0000-00", monthLabel: "-" };
      const y = d.getFullYear();
      const m = d.getMonth();
      return {
        monthKey: `${y}-${String(m + 1).padStart(2, "0")}`,
        monthLabel: `${MONTHS[m]}-${y}`,
      };
    };

    const summaryMap = new Map();
    const getOrCreateRow = (monthKey, monthLabel, skuVal, sourceVal, unitVal) => {
      const key = isSkuOnly
        ? `${skuVal}__${sourceVal}`
        : `${monthKey}__${skuVal}__${sourceVal}`;
      if (!summaryMap.has(key)) {
        summaryMap.set(key, {
          key,
          monthKey: isSkuOnly ? "" : monthKey,
          month: isSkuOnly ? "" : monthLabel,
          sku: skuVal,
          source: sourceVal,
          unit: (unitVal || "PCS").toUpperCase(),
          purchaseQty: 0,
          purchaseAmount: 0,
          returnQty: 0,
          returnAmount: 0,
          netQty: 0,
          netAmount: 0,
        });
      }
      return summaryMap.get(key);
    };

    for (const inv of matInvs) {
      const pName = String(inv.supplierName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const { monthKey, monthLabel } = fmtMonth(inv.invoiceDate);
      for (const it of inv.items || []) {
        const skuVal = String(it.sku || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter)) continue;
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, "Material", it.unit || "PCS");
        row.purchaseQty += Number(it.qty || 0);
        row.purchaseAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    for (const inv of prodInvs) {
      const pName = String(inv.billingPartyName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const { monthKey, monthLabel } = fmtMonth(inv.invoiceDate);
      for (const it of inv.items || []) {
        const skuVal = String(it.sku || it.particular || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter) && !String(it.particular || "").toLowerCase().includes(skuFilter)) {
          continue;
        }
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, "Finish Goods", "PCS");
        row.purchaseQty += Number(it.quantity || 0);
        row.purchaseAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    for (const dn of matDns) {
      const pName = String(dn.supplierName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const { monthKey, monthLabel } = fmtMonth(dn.debitNoteDate);
      for (const it of dn.items || []) {
        const skuVal = String(it.sku || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter)) continue;
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, "Material", it.unit || "PCS");
        row.returnQty += Number(it.qty || 0);
        row.returnAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    for (const dn of prodDns) {
      const pName = String(dn.billingPartyName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const { monthKey, monthLabel } = fmtMonth(dn.debitNoteDate);
      for (const it of dn.items || []) {
        const skuVal = String(it.sku || it.particular || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter) && !String(it.particular || "").toLowerCase().includes(skuFilter)) {
          continue;
        }
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, "Finish Goods", "PCS");
        row.returnQty += Number(it.quantity || 0);
        row.returnAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    const purchaseSummaryRows = Array.from(summaryMap.values())
      .map((r) => ({
        ...r,
        purchaseQty: Number(r.purchaseQty.toFixed(2)),
        purchaseAmount: Number(r.purchaseAmount.toFixed(2)),
        returnQty: Number(r.returnQty.toFixed(2)),
        returnAmount: Number(r.returnAmount.toFixed(2)),
        netQty: Number((r.purchaseQty - r.returnQty).toFixed(2)),
        netAmount: Number((r.purchaseAmount - r.returnAmount).toFixed(2)),
      }))
      .sort((a, b) => {
        if (!isSkuOnly && a.monthKey !== b.monthKey) return a.monthKey.localeCompare(b.monthKey);
        if (a.source !== b.source) return a.source.localeCompare(b.source);
        return a.sku.localeCompare(b.sku);
      });

    const purchaseSummaryTotal = {
      count: purchaseSummaryRows.length,
      purchaseQty: Number(purchaseSummaryRows.reduce((s, r) => s + r.purchaseQty, 0).toFixed(2)),
      purchaseAmount: Number(purchaseSummaryRows.reduce((s, r) => s + r.purchaseAmount, 0).toFixed(2)),
      returnQty: Number(purchaseSummaryRows.reduce((s, r) => s + r.returnQty, 0).toFixed(2)),
      returnAmount: Number(purchaseSummaryRows.reduce((s, r) => s + r.returnAmount, 0).toFixed(2)),
      netQty: Number(purchaseSummaryRows.reduce((s, r) => s + r.netQty, 0).toFixed(2)),
      netAmount: Number(purchaseSummaryRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2)),
    };

    return {
      purchaseSummaryRows,
      purchaseSummaryTotal,
      partyOptions,
      parties: [],
      grandTotal: {},
      kpis: {
        totalInvoices: purchaseSummaryRows.length,
        totalTaxable: purchaseSummaryTotal.purchaseAmount,
        totalGst: 0,
        netAmount: purchaseSummaryTotal.netAmount,
      },
      rows: purchaseSummaryRows,
      total: purchaseSummaryRows.length,
      page: 1,
      limit: purchaseSummaryRows.length || 20,
    };
  }

  const [prodInvs, matInvs, prodDns, matDns, allPartyDueDays] = await Promise.all([
    prisma.purchaseInvoice.findMany({
      where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
      select: {
        id: true,
        invoiceNo: true,
        invoiceDate: true,
        invoiceType: true,
        challanNo: true,
        billingPartyName: true,
        totalQuantity: true,
        amountBeforeTax: true,
        sgstAmount: true,
        cgstAmount: true,
        igstAmount: true,
        amountAfterTax: true,
        totalGst: true,
        netAmount: true,
        receivedAmount: true,
        status: true,
      },
    }),
    prisma.materialPurchaseInvoice.findMany({
      where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
      select: {
        id: true,
        invoiceNo: true,
        invoiceDate: true,
        invoiceType: true,
        partyBillNo: true,
        supplierName: true,
        totalQty: true,
        beforeTaxAmount: true,
        sgstAmount: true,
        cgstAmount: true,
        igstAmount: true,
        afterTaxAmount: true,
        tdsAmount: true,
        netAmount: true,
        paidAmount: true,
        balanceAmount: true,
        paymentStatus: true,
      },
    }),
    prisma.purchaseDebitNote.findMany({
      where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
      select: {
        billingPartyName: true,
        debitNoteType: true,
        netAmount: true,
      },
    }),
    prisma.materialPurchaseDebitNote.findMany({
      where: { userId, ...(dateRange ? { debitNoteDate: dateRange } : {}) },
      select: {
        supplierName: true,
        debitNoteType: true,
        netAmount: true,
      },
    }),
    prisma.party.findMany({
      where: { userId },
      select: { partyName: true, billDueDays: true },
    }),
  ]);

  const dueDaysMap = new Map();
  for (const pt of allPartyDueDays) {
    const k = String(pt.partyName || "").trim().toLowerCase();
    if (k) dueDaysMap.set(k, Number(pt.billDueDays || 0));
  }

  const dnByPartyName = new Map();
  const addDn = (name, type, amt) => {
    const k = String(name || "").trim().toLowerCase();
    if (!k) return;
    const prev = dnByPartyName.get(k) || { debitNote: 0, discountDebitNote: 0 };
    if (String(type || "").toLowerCase().includes("discount")) {
      prev.discountDebitNote += Number(amt || 0);
    } else {
      prev.debitNote += Number(amt || 0);
    }
    dnByPartyName.set(k, prev);
  };
  for (const dn of prodDns) addDn(dn.billingPartyName, dn.debitNoteType, dn.netAmount);
  for (const dn of matDns) addDn(dn.supplierName, dn.debitNoteType, dn.netAmount);

  let combined = [
    ...prodInvs.map((inv) => {
      const taxable = Number(inv.amountBeforeTax || 0);
      const sgst = Number(inv.sgstAmount || 0);
      const cgst = Number(inv.cgstAmount || 0);
      const igst = Number(inv.igstAmount || 0);
      const beforeTds = Number(inv.amountAfterTax || taxable + sgst + cgst + igst);
      const net = Number(inv.netAmount || 0);
      const paid = Number(inv.receivedAmount || 0);
      const balance = Math.max(0, Math.round((net - paid) * 100) / 100);
      return {
        id: `p_${inv.id}`,
        date: inv.invoiceDate,
        partyBillNo: inv.challanNo || "-",
        invoiceNo: inv.invoiceNo,
        invoiceType: inv.invoiceType || "Tax Invoice",
        invoiceFor: "Finish Goods",
        partyName: inv.billingPartyName || "Unknown",
        qty: Number(inv.totalQuantity || 0),
        taxableAmount: taxable,
        sgst,
        cgst,
        igst,
        beforeTds,
        tds: 0,
        netAmount: net,
        paidAmount: paid,
        balanceAmount: balance,
        status: inv.status || "Generated",
      };
    }),
    ...matInvs.map((inv) => {
      const taxable = Number(inv.beforeTaxAmount || 0);
      const sgst = Number(inv.sgstAmount || 0);
      const cgst = Number(inv.cgstAmount || 0);
      const igst = Number(inv.igstAmount || 0);
      const beforeTds = Number(inv.afterTaxAmount || taxable + sgst + cgst + igst);
      const tds = Number(inv.tdsAmount || 0);
      const net = Number(inv.netAmount || 0);
      const paid = Number(inv.paidAmount || 0);
      const balance =
        inv.balanceAmount !== undefined && inv.balanceAmount !== null
          ? Number(inv.balanceAmount)
          : Math.max(0, Math.round((net - paid) * 100) / 100);
      return {
        id: `m_${inv.id}`,
        date: inv.invoiceDate,
        partyBillNo: inv.partyBillNo || "-",
        invoiceNo: inv.invoiceNo,
        invoiceType: inv.invoiceType || "Tax Invoice",
        invoiceFor: "Material",
        partyName: inv.supplierName || "Unknown",
        qty: Number(inv.totalQty || 0),
        taxableAmount: taxable,
        sgst,
        cgst,
        igst,
        beforeTds,
        tds,
        netAmount: net,
        paidAmount: paid,
        balanceAmount: balance,
        status: inv.paymentStatus || "Due",
      };
    }),
  ];

  if (reportKey === "outstanding-invoice") {
    combined = combined.filter((r) => r.balanceAmount > 0);
  } else if (reportKey === "tds-deduction") {
    combined = combined.filter((r) => r.tds > 0);
  }

  if (status && status !== "All") {
    combined = combined.filter(
      (r) => r.invoiceFor.toLowerCase().includes(status.toLowerCase()) || r.status.toLowerCase() === status.toLowerCase()
    );
  }
  if (q) {
    combined = combined.filter(
      (r) =>
        r.partyName.toLowerCase().includes(q) ||
        r.invoiceNo.toLowerCase().includes(q) ||
        r.partyBillNo.toLowerCase().includes(q)
    );
  }

  combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Group by Party Name
  const partyMap = new Map();
  for (const r of combined) {
    const key = r.partyName.trim() || "Unknown";
    if (!partyMap.has(key)) {
      partyMap.set(key, {
        partyName: key,
        count: 0,
        qty: 0,
        taxableAmount: 0,
        sgst: 0,
        cgst: 0,
        igst: 0,
        beforeTds: 0,
        tds: 0,
        netAmount: 0,
        paidAmount: 0,
        balanceAmount: 0,
        items: [],
      });
    }
    const p = partyMap.get(key);
    p.count += 1;
    p.qty += r.qty;
    p.taxableAmount += r.taxableAmount;
    p.sgst += r.sgst;
    p.cgst += r.cgst;
    p.igst += r.igst;
    p.beforeTds += r.beforeTds;
    p.tds += r.tds;
    p.netAmount += r.netAmount;
    p.paidAmount += r.paidAmount;
    p.balanceAmount += r.balanceAmount;
    p.items.push(r);
  }

  const nowMs = Date.now();
  const parties = Array.from(partyMap.values()).sort((a, b) => b.netAmount - a.netAmount);
  for (const p of parties) {
    const keyLower = p.partyName.trim().toLowerCase();
    const dn = dnByPartyName.get(keyLower) || { debitNote: 0, discountDebitNote: 0 };
    const billDueDays = dueDaysMap.get(keyLower) || 0;
    p.gstAmount = Number((p.sgst + p.cgst + p.igst).toFixed(2));
    p.debitNoteAmount = Number(dn.debitNote.toFixed(2));
    p.discountDebitNoteAmount = Number(dn.discountDebitNote.toFixed(2));
    p.pendingAmount = Math.max(
      0,
      Number((p.netAmount - p.debitNoteAmount - p.discountDebitNoteAmount - p.paidAmount).toFixed(2))
    );

    p.items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    let runningCumulative = 0;
    for (const item of p.items) {
      runningCumulative += Number(item.netAmount || 0);
      item.cumulativeAmount = Number(runningCumulative.toFixed(2));
      item.gstAmount = Number((item.sgst + item.cgst + item.igst).toFixed(2));
      const dueDateObj = new Date(item.date);
      dueDateObj.setDate(dueDateObj.getDate() + billDueDays);
      const diffDays = Math.ceil((dueDateObj.getTime() - nowMs) / (1000 * 60 * 60 * 24));
      let paymentStatus = "Due";
      if (item.balanceAmount <= 0) {
        paymentStatus = "Paid";
      } else if (diffDays < 0) {
        paymentStatus = `Overdue (${Math.abs(diffDays)})`;
      } else if (billDueDays > 0) {
        paymentStatus = `In-Grace (${diffDays})`;
      }
      item.dueDate = dueDateObj.toISOString();
      item.paymentStatus = paymentStatus;
    }
  }
  const grandTotal = {
    partyCount: parties.length,
    qty: parties.reduce((s, p) => s + p.qty, 0),
    taxableAmount: parties.reduce((s, p) => s + p.taxableAmount, 0),
    sgst: parties.reduce((s, p) => s + p.sgst, 0),
    cgst: parties.reduce((s, p) => s + p.cgst, 0),
    igst: parties.reduce((s, p) => s + p.igst, 0),
    gstAmount: parties.reduce((s, p) => s + (p.gstAmount || 0), 0),
    debitNoteAmount: parties.reduce((s, p) => s + (p.debitNoteAmount || 0), 0),
    discountDebitNoteAmount: parties.reduce((s, p) => s + (p.discountDebitNoteAmount || 0), 0),
    beforeTds: parties.reduce((s, p) => s + p.beforeTds, 0),
    tds: parties.reduce((s, p) => s + p.tds, 0),
    netAmount: parties.reduce((s, p) => s + p.netAmount, 0),
    paidAmount: parties.reduce((s, p) => s + p.paidAmount, 0),
    balanceAmount: parties.reduce((s, p) => s + p.balanceAmount, 0),
    pendingAmount: parties.reduce((s, p) => s + (p.pendingAmount || 0), 0),
  };

  return {
    parties,
    grandTotal,
    kpis: {
      totalInvoices: combined.length,
      totalTaxable: grandTotal.taxableAmount,
      totalGst: grandTotal.sgst + grandTotal.cgst + grandTotal.igst,
      netAmount: grandTotal.netAmount,
    },
    rows: combined,
    total: combined.length,
    page: 1,
    limit: combined.length || 20,
  };
};

export const getSalesAccountReportRepo = async (userId, filters = {}) => {
  const {
    search = "",
    status = "All",
    startDate = "",
    endDate = "",
    reportKey = "outstanding-invoice",
    party = "",
    sku = "",
    groupBy = "month-sku",
    materialSku = "",
    productSku = "",
    invoiceType = "All",
  } = filters;
  const q = String(search || "").trim().toLowerCase();
  const dateRange = parseDateRange(startDate, endDate);

  const invWhere = { userId };
  if (dateRange) invWhere.invoiceDate = dateRange;
  if (status && status !== "All") invWhere.invoiceType = status;

  const cnWhere = { userId };
  if (dateRange) cnWhere.creditNoteDate = dateRange;

  if (reportKey === "sales-summary") {
    const [invoices, creditNotes, allParties] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: invWhere,
        select: {
          id: true,
          invoiceDate: true,
          billingPartyName: true,
          challan: {
            select: {
              salesFor: true,
              items: { select: { sku: true, size: true } },
            },
          },
          items: {
            select: {
              sku: true,
              particular: true,
              quantity: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { invoiceDate: "asc" },
      }),
      prisma.salesCreditNote.findMany({
        where: cnWhere,
        select: {
          id: true,
          creditNoteDate: true,
          billingPartyName: true,
          salesFor: true,
          items: {
            select: {
              sku: true,
              particular: true,
              quantity: true,
              taxableAmount: true,
              amount: true,
            },
          },
        },
        orderBy: { creditNoteDate: "asc" },
      }),
      prisma.party.findMany({
        where: { userId },
        select: { partyName: true },
      }),
    ]);

    const partySet = new Set();
    for (const p of allParties) {
      const name = String(p.partyName || "").trim();
      if (name) partySet.add(name);
    }
    for (const inv of invoices) {
      const name = String(inv.billingPartyName || "").trim();
      if (name) partySet.add(name);
    }
    for (const cn of creditNotes) {
      const name = String(cn.billingPartyName || "").trim();
      if (name) partySet.add(name);
    }
    const partyOptions = Array.from(partySet).sort((a, b) => a.localeCompare(b));

    const partyFilter = String(party || "").trim().toLowerCase();
    const skuFilter = String(sku || search || "").trim().toLowerCase();
    const isSkuOnly = groupBy === "sku";
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const fmtMonth = (dt) => {
      const d = new Date(dt);
      if (isNaN(d.getTime())) return { monthKey: "0000-00", monthLabel: "-" };
      const y = d.getFullYear();
      const m = d.getMonth();
      return {
        monthKey: `${y}-${String(m + 1).padStart(2, "0")}`,
        monthLabel: `${MONTHS[m]}-${y}`,
      };
    };

    const summaryMap = new Map();
    const getOrCreateRow = (monthKey, monthLabel, skuVal, sourceVal) => {
      const key = isSkuOnly
        ? `${skuVal}__${sourceVal}`
        : `${monthKey}__${skuVal}__${sourceVal}`;
      if (!summaryMap.has(key)) {
        const unit = sourceVal.toLowerCase().includes("material") ? "MTR" : "PCS";
        summaryMap.set(key, {
          key,
          monthKey: isSkuOnly ? "" : monthKey,
          month: isSkuOnly ? "" : monthLabel,
          sku: skuVal,
          source: sourceVal,
          unit,
          salesQty: 0,
          salesAmount: 0,
          returnQty: 0,
          returnAmount: 0,
          netQty: 0,
          netAmount: 0,
        });
      }
      return summaryMap.get(key);
    };

    for (const inv of invoices) {
      const pName = String(inv.billingPartyName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const source = inv.challan?.salesFor || "Product";
      const { monthKey, monthLabel } = fmtMonth(inv.invoiceDate);
      for (const it of inv.items || []) {
        const skuVal = String(it.sku || it.particular || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter) && !String(it.particular || "").toLowerCase().includes(skuFilter)) {
          continue;
        }
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, source);
        row.salesQty += Number(it.quantity || 0);
        row.salesAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    for (const cn of creditNotes) {
      const pName = String(cn.billingPartyName || "").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const source = cn.salesFor || "Product";
      const { monthKey, monthLabel } = fmtMonth(cn.creditNoteDate);
      for (const it of cn.items || []) {
        const skuVal = String(it.sku || it.particular || "-").trim();
        if (skuFilter && !skuVal.toLowerCase().includes(skuFilter) && !String(it.particular || "").toLowerCase().includes(skuFilter)) {
          continue;
        }
        const row = getOrCreateRow(monthKey, monthLabel, skuVal, source);
        row.returnQty += Number(it.quantity || 0);
        row.returnAmount += Number(it.taxableAmount || it.amount || 0);
      }
    }

    const summaryRows = Array.from(summaryMap.values())
      .map((r) => ({
        ...r,
        salesAmount: Number(r.salesAmount.toFixed(2)),
        returnAmount: Number(r.returnAmount.toFixed(2)),
        netQty: r.salesQty - r.returnQty,
        netAmount: Number((r.salesAmount - r.returnAmount).toFixed(2)),
      }))
      .sort((a, b) => {
        if (!isSkuOnly && a.monthKey !== b.monthKey) return a.monthKey.localeCompare(b.monthKey);
        if (a.source !== b.source) return a.source.localeCompare(b.source);
        return a.sku.localeCompare(b.sku);
      });

    const summaryTotal = {
      count: summaryRows.length,
      salesQty: summaryRows.reduce((s, r) => s + r.salesQty, 0),
      salesAmount: Number(summaryRows.reduce((s, r) => s + r.salesAmount, 0).toFixed(2)),
      returnQty: summaryRows.reduce((s, r) => s + r.returnQty, 0),
      returnAmount: Number(summaryRows.reduce((s, r) => s + r.returnAmount, 0).toFixed(2)),
      netQty: summaryRows.reduce((s, r) => s + r.netQty, 0),
      netAmount: Number(summaryRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2)),
    };

    return {
      summaryRows,
      summaryTotal,
      partyOptions,
      parties: [],
      grandTotal: {},
      kpis: {
        totalInvoices: summaryRows.length,
        totalTaxable: summaryTotal.salesAmount,
        totalGst: 0,
        netAmount: summaryTotal.netAmount,
      },
      rows: summaryRows,
      total: summaryRows.length,
      page: 1,
      limit: summaryRows.length || 20,
    };
  }

  if (reportKey === "sales-detail") {
    const detailInvWhere = { userId };
    if (dateRange) detailInvWhere.invoiceDate = dateRange;
    const invTypeFilter = invoiceType && invoiceType !== "All" ? invoiceType : status !== "All" ? status : "";
    if (invTypeFilter) detailInvWhere.invoiceType = invTypeFilter;

    const [
      invoices,
      allParties,
      allMaterials,
      allMaterialVariants,
      allProducts,
      allProductVariants,
      allInvMeta,
    ] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: detailInvWhere,
        select: {
          id: true,
          invoiceDate: true,
          invoiceNo: true,
          invoiceType: true,
          billingPartyName: true,
          challan: {
            select: {
              salesFor: true,
              items: { select: { sku: true, size: true } },
            },
          },
          items: {
            select: {
              id: true,
              sku: true,
              particular: true,
              quantity: true,
              rate: true,
              taxableAmount: true,
              amount: true,
              sgstAmount: true,
              cgstAmount: true,
              igstAmount: true,
              total: true,
            },
          },
        },
        orderBy: [{ invoiceDate: "asc" }, { invoiceNo: "asc" }],
      }),
      prisma.party.findMany({
        where: { userId },
        select: { partyName: true },
      }),
      prisma.material.findMany({
        where: { userId },
        select: { sku: true, masterSku: true },
      }),
      prisma.materialVariant.findMany({
        where: { material: { userId } },
        select: { variantSku: true },
      }),
      prisma.product.findMany({
        where: { userId },
        select: { sku: true, masterSku: true },
      }),
      prisma.productVariant.findMany({
        where: { product: { userId } },
        select: { variantSku: true },
      }),
      prisma.salesInvoice.findMany({
        where: { userId },
        select: {
          billingPartyName: true,
          invoiceType: true,
          challan: { select: { salesFor: true } },
          items: { select: { sku: true } },
        },
      }),
    ]);

    const partySet = new Set();
    const materialSkuSet = new Set();
    const productSkuSet = new Set();
    const invoiceTypeSet = new Set(["Tax Invoice", "Retail Invoice", "Bill of Supply"]);

    for (const p of allParties) {
      const name = String(p.partyName || "").trim();
      if (name) partySet.add(name);
    }
    for (const m of allMaterials) {
      if (m.sku) materialSkuSet.add(m.sku.trim());
      if (m.masterSku) materialSkuSet.add(m.masterSku.trim());
    }
    for (const mv of allMaterialVariants) {
      if (mv.variantSku) materialSkuSet.add(mv.variantSku.trim());
    }
    for (const pr of allProducts) {
      if (pr.sku) productSkuSet.add(pr.sku.trim());
      if (pr.masterSku) productSkuSet.add(pr.masterSku.trim());
    }
    for (const pv of allProductVariants) {
      if (pv.variantSku) productSkuSet.add(pv.variantSku.trim());
    }
    for (const inv of allInvMeta) {
      if (inv.billingPartyName) partySet.add(inv.billingPartyName.trim());
      if (inv.invoiceType) invoiceTypeSet.add(inv.invoiceType.trim());
      const src = inv.challan?.salesFor || "Product";
      for (const it of inv.items || []) {
        if (!it.sku) continue;
        if (src.toLowerCase().includes("material")) {
          materialSkuSet.add(it.sku.trim());
        } else {
          productSkuSet.add(it.sku.trim());
        }
      }
    }

    const partyFilter = String(party || "").trim().toLowerCase();
    const matSkuFilter = String(materialSku || "").trim().toLowerCase();
    const prodSkuFilter = String(productSku || "").trim().toLowerCase();

    const detailRows = [];
    for (const inv of invoices) {
      const pName = String(inv.billingPartyName || "Unknown").trim();
      if (partyFilter && partyFilter !== "all" && pName.toLowerCase() !== partyFilter) continue;
      const source = inv.challan?.salesFor || "Product";
      const isMaterial = source.toLowerCase().includes("material");

      for (const it of inv.items || []) {
        const skuVal = String(it.sku || it.particular || "-").trim();
        if (matSkuFilter && matSkuFilter !== "all") {
          if (!isMaterial || skuVal.toLowerCase() !== matSkuFilter) continue;
        }
        if (prodSkuFilter && prodSkuFilter !== "all") {
          if (isMaterial || skuVal.toLowerCase() !== prodSkuFilter) continue;
        }
        const qty = Number(it.quantity || 0);
        const rate = Number(it.rate || 0);
        const taxable = Number(it.taxableAmount || it.amount || 0);
        const gst = Number((it.sgstAmount || 0) + (it.cgstAmount || 0) + (it.igstAmount || 0));
        const net = Number(it.total || taxable + gst || 0);
        const matchedChallanItem = (inv.challan?.items || []).find(
          (ci) => String(ci.sku || "").trim().toLowerCase() === skuVal.toLowerCase()
        );
        let sizeVal = matchedChallanItem?.size || "";
        if (!sizeVal && !isMaterial) {
          const m = skuVal.match(/-(XXXL|XXL|XL|XS|S|M|L|\d{2})$/i);
          if (m) sizeVal = m[1].toUpperCase();
        }

        detailRows.push({
          id: `${inv.id}_${it.id}`,
          date: inv.invoiceDate,
          invoiceNo: inv.invoiceNo,
          invoiceType: inv.invoiceType || "Tax Invoice",
          partyName: pName,
          source,
          sku: skuVal,
          size: sizeVal,
          particular: it.particular || skuVal,
          qty,
          rate,
          taxableAmount: Number(taxable.toFixed(2)),
          gstAmount: Number(gst.toFixed(2)),
          netAmount: Number(net.toFixed(2)),
        });
      }
    }

    const detailTotal = {
      count: detailRows.length,
      qty: detailRows.reduce((s, r) => s + r.qty, 0),
      taxableAmount: Number(detailRows.reduce((s, r) => s + r.taxableAmount, 0).toFixed(2)),
      gstAmount: Number(detailRows.reduce((s, r) => s + r.gstAmount, 0).toFixed(2)),
      netAmount: Number(detailRows.reduce((s, r) => s + r.netAmount, 0).toFixed(2)),
    };

    return {
      detailRows,
      detailTotal,
      detailFilterOptions: {
        parties: Array.from(partySet).sort((a, b) => a.localeCompare(b)),
        materialSkus: Array.from(materialSkuSet).sort((a, b) => a.localeCompare(b)),
        productSkus: Array.from(productSkuSet).sort((a, b) => a.localeCompare(b)),
        invoiceTypes: ["All", ...Array.from(invoiceTypeSet).sort((a, b) => a.localeCompare(b))],
      },
      parties: [],
      grandTotal: {},
      kpis: {
        totalInvoices: detailRows.length,
        totalTaxable: detailTotal.taxableAmount,
        totalGst: detailTotal.gstAmount,
        netAmount: detailTotal.netAmount,
      },
      rows: detailRows,
      total: detailRows.length,
      page: 1,
      limit: detailRows.length || 20,
    };
  }

  const [invoices, creditNotes] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: invWhere,
      include: { party: { select: { billDueDays: true } } },
      orderBy: { invoiceDate: "asc" },
    }),
    prisma.salesCreditNote.findMany({
      where: cnWhere,
      select: {
        id: true,
        partyId: true,
        billingPartyName: true,
        netAmount: true,
        tdsAmount: true,
      },
    }),
  ]);

  const nowMs = Date.now();
  let combined = invoices.map((inv) => {
    const qty = Number(inv.totalQuantity || 0);
    const taxable = Number(inv.amountBeforeTax || 0);
    const sgst = Number(inv.sgstAmount || 0);
    const cgst = Number(inv.cgstAmount || 0);
    const igst = Number(inv.igstAmount || 0);
    const gst = Number(inv.totalGst || sgst + cgst + igst || 0);
    const net = Number(inv.netAmount || 0);
    const received = Number(inv.receivedAmount || 0);
    const pending = Math.max(0, Number((net - received).toFixed(2)));
    const billDueDays = Number(inv.party?.billDueDays || 0);
    const dueDateObj = new Date(inv.invoiceDate);
    dueDateObj.setDate(dueDateObj.getDate() + billDueDays);
    const diffDays = Math.ceil((dueDateObj.getTime() - nowMs) / (1000 * 60 * 60 * 24));
    let paymentStatus = "Due";
    if (pending <= 0) {
      paymentStatus = "Paid";
    } else if (diffDays < 0) {
      paymentStatus = `Overdue (${Math.abs(diffDays)})`;
    } else if (billDueDays > 0) {
      paymentStatus = `In-Grace (${diffDays})`;
    }
    return {
      id: inv.id,
      date: inv.invoiceDate,
      dueDate: dueDateObj.toISOString(),
      paymentStatus,
      invoiceNo: inv.invoiceNo,
      invoiceType: inv.invoiceType || "Tax Invoice",
      challanNo: inv.challanNo || "-",
      partyId: inv.partyId || null,
      partyName: inv.billingPartyName || "Unknown",
      qty,
      taxableAmount: taxable,
      sgst,
      cgst,
      igst,
      gstAmount: gst,
      totalGst: gst,
      creditNoteAmount: 0,
      tdsAmount: 0,
      netAmount: net,
      receivedAmount: received,
      pendingAmount: pending,
      status: inv.status || "Generated",
    };
  });

  if (q) {
    combined = combined.filter(
      (r) =>
        r.partyName.toLowerCase().includes(q) ||
        r.invoiceNo.toLowerCase().includes(q) ||
        r.challanNo.toLowerCase().includes(q)
    );
  }

  // Aggregate Credit Notes & TDS per party (matched by partyId or normalized partyName)
  const cnByPartyId = new Map();
  const cnByPartyName = new Map();
  for (const cn of creditNotes) {
    const cnNet = Number(cn.netAmount || 0);
    const cnTds = Number(cn.tdsAmount || 0);
    if (cn.partyId) {
      const prev = cnByPartyId.get(cn.partyId) || { creditNote: 0, tds: 0 };
      prev.creditNote += cnNet;
      prev.tds += cnTds;
      cnByPartyId.set(cn.partyId, prev);
    }
    const nameKey = String(cn.billingPartyName || "").trim().toLowerCase();
    if (nameKey) {
      const prev = cnByPartyName.get(nameKey) || { creditNote: 0, tds: 0 };
      prev.creditNote += cnNet;
      prev.tds += cnTds;
      cnByPartyName.set(nameKey, prev);
    }
  }

  const partyMap = new Map();
  for (const r of combined) {
    const key = r.partyName.trim() || "Unknown";
    if (!partyMap.has(key)) {
      const cnTotals =
        (r.partyId && cnByPartyId.get(r.partyId)) ||
        cnByPartyName.get(key.toLowerCase()) ||
        { creditNote: 0, tds: 0 };
      partyMap.set(key, {
        partyName: key,
        count: 0,
        qty: 0,
        taxableAmount: 0,
        gstAmount: 0,
        creditNoteAmount: Number(cnTotals.creditNote.toFixed(2)),
        tdsAmount: Number(cnTotals.tds.toFixed(2)),
        netAmount: 0,
        receivedAmount: 0,
        pendingAmount: 0,
        items: [],
      });
    }
    const p = partyMap.get(key);
    p.count += 1;
    p.qty += r.qty;
    p.taxableAmount += r.taxableAmount;
    p.gstAmount += r.gstAmount;
    p.netAmount += r.netAmount;
    p.receivedAmount += r.receivedAmount;
    p.items.push(r);
  }

  let parties = Array.from(partyMap.values()).map((p) => {
    p.items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    let runningCumulative = 0;
    for (const item of p.items) {
      runningCumulative += Number(item.netAmount || 0);
      item.cumulativeAmount = Number(runningCumulative.toFixed(2));
    }
    const pending = Math.max(
      0,
      Number((p.netAmount - p.creditNoteAmount - p.tdsAmount - p.receivedAmount).toFixed(2))
    );
    return {
      ...p,
      taxableAmount: Number(p.taxableAmount.toFixed(2)),
      gstAmount: Number(p.gstAmount.toFixed(2)),
      netAmount: Number(p.netAmount.toFixed(2)),
      receivedAmount: Number(p.receivedAmount.toFixed(2)),
      pendingAmount: pending,
    };
  });

  if (reportKey === "outstanding-invoice") {
    parties = parties.filter((p) => p.pendingAmount > 0);
  }

  parties.sort((a, b) => a.partyName.localeCompare(b.partyName));

  const grandTotal = {
    partyCount: parties.length,
    qty: parties.reduce((s, p) => s + p.qty, 0),
    taxableAmount: Number(parties.reduce((s, p) => s + p.taxableAmount, 0).toFixed(2)),
    gstAmount: Number(parties.reduce((s, p) => s + p.gstAmount, 0).toFixed(2)),
    creditNoteAmount: Number(parties.reduce((s, p) => s + p.creditNoteAmount, 0).toFixed(2)),
    tdsAmount: Number(parties.reduce((s, p) => s + p.tdsAmount, 0).toFixed(2)),
    netAmount: Number(parties.reduce((s, p) => s + p.netAmount, 0).toFixed(2)),
    receivedAmount: Number(parties.reduce((s, p) => s + p.receivedAmount, 0).toFixed(2)),
    pendingAmount: Number(parties.reduce((s, p) => s + p.pendingAmount, 0).toFixed(2)),
  };

  return {
    parties,
    grandTotal,
    kpis: {
      totalInvoices: combined.length,
      totalTaxable: grandTotal.taxableAmount,
      totalGst: grandTotal.gstAmount,
      netAmount: grandTotal.netAmount,
    },
    rows: combined,
    total: combined.length,
    page: 1,
    limit: combined.length || 20,
  };
};

export const getCustomReportRepo = async (userId, filters = {}) => {
  const {
    reportKey = "",
    search = "",
    startDate = "",
    endDate = "",
    ledgerKey = "",
    taxInvoice = "true",
    retailInvoice = "true",
    allCompanies = "false",
  } = filters;
  const q = String(search || "").trim().toLowerCase();
  const dateRange = parseDateRange(startDate, endDate);

  if (!reportKey) {
    return { reportKey: "", columns: [], rows: [], totalRow: null };
  }

  if (reportKey === "account-payable") {
    const asOnDate = filters.asOnDate || endDate || "";
    let asOnEnd = null;
    if (asOnDate) {
      const d = new Date(asOnDate);
      if (!isNaN(d.getTime())) {
        d.setUTCHours(23, 59, 59, 999);
        asOnEnd = d;
      }
    }

    const [prodInvs, matInvs, partiesMeta] = await Promise.all([
      prisma.purchaseInvoice.findMany({
        where: { userId, ...(asOnEnd ? { invoiceDate: { lte: asOnEnd } } : {}) },
        select: { supplierId: true, billingPartyName: true, netAmount: true, receivedAmount: true },
      }),
      prisma.materialPurchaseInvoice.findMany({
        where: { userId, ...(asOnEnd ? { invoiceDate: { lte: asOnEnd } } : {}) },
        select: { supplierId: true, supplierName: true, netAmount: true, paidAmount: true, balanceAmount: true },
      }),
      prisma.party.findMany({
        where: { userId, isActive: true },
        select: { id: true, partyName: true, accountHead: true, phone: true, whatsapp: true },
      }),
    ]);

    const partyById = new Map();
    const partyByName = new Map();
    for (const p of partiesMeta) {
      partyById.set(p.id, p);
      partyByName.set(String(p.partyName || "").trim().toLowerCase(), p);
    }

    const map = new Map();
    const add = (supplierId, name, net, paid, explicitBal) => {
      const partyName = String(name || "Unknown").trim();
      const meta =
        (supplierId && partyById.get(supplierId)) ||
        partyByName.get(partyName.toLowerCase());
      const key = partyName.toLowerCase();
      const prev = map.get(key) || {
        partyName: meta?.partyName || partyName,
        accountGroup: meta?.accountHead || "Sundry Creditors",
        contactNo: meta?.phone || meta?.whatsapp || "-",
        amount: 0,
      };
      const bal =
        explicitBal != null
          ? Number(explicitBal)
          : Math.max(0, Number(net || 0) - Number(paid || 0));
      prev.amount += bal;
      map.set(key, prev);
    };

    prodInvs.forEach((i) => add(i.supplierId, i.billingPartyName, i.netAmount, i.receivedAmount, null));
    matInvs.forEach((i) => add(i.supplierId, i.supplierName, i.netAmount, i.paidAmount, i.balanceAmount));

    let rows = Array.from(map.values())
      .filter((r) => r.amount > 0)
      .map((r) => ({
        ...r,
        amount: Math.round(r.amount * 100) / 100,
      }))
      .sort((a, b) => a.partyName.localeCompare(b.partyName));

    if (q) rows = rows.filter((r) => r.partyName.toLowerCase().includes(q));

    const totalAmount = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;

    return {
      reportKey,
      columns: [
        { key: "partyName", label: "Party Name." },
        { key: "accountGroup", label: "Account Group." },
        { key: "contactNo", label: "Contact No." },
        { key: "amount", label: "Amount.", align: "right", currency: true },
      ],
      rows,
      totalRow: {
        count: rows.length,
        totalAmount,
      },
    };
  }

  if (reportKey === "account-receivable") {
    const asOnDate = filters.asOnDate || endDate || "";
    let asOnEnd = null;
    if (asOnDate) {
      const d = new Date(asOnDate);
      if (!isNaN(d.getTime())) {
        d.setUTCHours(23, 59, 59, 999);
        asOnEnd = d;
      }
    }

    const [salesInvs, partiesMeta] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: { userId, ...(asOnEnd ? { invoiceDate: { lte: asOnEnd } } : {}) },
        select: { partyId: true, billingPartyName: true, netAmount: true, receivedAmount: true },
      }),
      prisma.party.findMany({
        where: { userId, isActive: true },
        select: { id: true, partyName: true, accountHead: true, phone: true, whatsapp: true },
      }),
    ]);

    const partyById = new Map();
    const partyByName = new Map();
    for (const p of partiesMeta) {
      partyById.set(p.id, p);
      partyByName.set(String(p.partyName || "").trim().toLowerCase(), p);
    }

    const map = new Map();
    for (const i of salesInvs) {
      const partyName = String(i.billingPartyName || "Unknown").trim();
      const meta =
        (i.partyId && partyById.get(i.partyId)) ||
        partyByName.get(partyName.toLowerCase());
      const key = partyName.toLowerCase();
      const prev = map.get(key) || {
        partyName: meta?.partyName || partyName,
        accountGroup: meta?.accountHead || "Sundry Debtors",
        contactNo: meta?.phone || meta?.whatsapp || "-",
        amount: 0,
      };
      const net = Number(i.netAmount || 0);
      const rec = Number(i.receivedAmount || 0);
      prev.amount += Math.max(0, net - rec);
      map.set(key, prev);
    }

    let rows = Array.from(map.values())
      .filter((r) => r.amount > 0)
      .map((r) => ({
        ...r,
        amount: Math.round(r.amount * 100) / 100,
      }))
      .sort((a, b) => a.partyName.localeCompare(b.partyName));

    if (q) rows = rows.filter((r) => r.partyName.toLowerCase().includes(q));

    const totalAmount = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;

    return {
      reportKey,
      columns: [
        { key: "partyName", label: "Party Name." },
        { key: "accountGroup", label: "Account Group." },
        { key: "contactNo", label: "Contact No." },
        { key: "amount", label: "Amount.", align: "right", currency: true },
      ],
      rows,
      totalRow: {
        count: rows.length,
        totalAmount,
      },
    };
  }

  if (reportKey === "collection") {
    const partyFilter = String(filters.party || "").trim();
    const voucherTypeFilter = String(filters.voucherType || "All").trim();

    const [bankRecs, cashRecs, partiesMeta] = await Promise.all([
      prisma.bankVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Receipt", "Advance Receipt"] },
          ...(dateRange ? { date: dateRange } : {}),
        },
        select: { date: true, voucherNo: true, bankBookName: true, partyName: true, entryType: true, narration: true, amount: true },
      }),
      prisma.cashVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Receipt", "Advance Receipt"] },
          ...(dateRange ? { date: dateRange } : {}),
        },
        select: { date: true, voucherNo: true, cashBookName: true, partyName: true, entryType: true, narration: true, amount: true },
      }),
      prisma.party.findMany({
        where: { userId, isActive: true },
        select: { partyName: true },
        orderBy: { partyName: "asc" },
      }),
    ]);

    const partyOptions = Array.from(
      new Set([
        ...partiesMeta.map((p) => p.partyName).filter(Boolean),
        ...bankRecs.map((v) => v.partyName).filter(Boolean),
        ...cashRecs.map((v) => v.partyName).filter(Boolean),
      ])
    ).sort((a, b) => a.localeCompare(b));

    let rows = [
      ...bankRecs.map((v) => ({
        date: v.date,
        mode: "Bank",
        voucherNo: String(v.voucherNo),
        book: v.bankBookName,
        partyName: v.partyName,
        entryType: v.entryType,
        narration: v.narration || "-",
        amount: Math.round(Number(v.amount || 0) * 100) / 100,
      })),
      ...cashRecs.map((v) => ({
        date: v.date,
        mode: "Cash",
        voucherNo: String(v.voucherNo),
        book: v.cashBookName,
        partyName: v.partyName,
        entryType: v.entryType,
        narration: v.narration || "-",
        amount: Math.round(Number(v.amount || 0) * 100) / 100,
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    if (partyFilter && partyFilter !== "All") {
      rows = rows.filter((r) => r.partyName.toLowerCase() === partyFilter.toLowerCase());
    }
    if (voucherTypeFilter && voucherTypeFilter !== "All") {
      if (voucherTypeFilter === "Bank" || voucherTypeFilter === "Cash") {
        rows = rows.filter((r) => r.mode.toLowerCase() === voucherTypeFilter.toLowerCase());
      } else {
        rows = rows.filter((r) => r.entryType.toLowerCase() === voucherTypeFilter.toLowerCase());
      }
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.partyName.toLowerCase().includes(q) ||
          r.book.toLowerCase().includes(q) ||
          r.narration.toLowerCase().includes(q)
      );
    }

    const totalAmount = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;

    return {
      reportKey,
      partyOptions,
      columns: [
        { key: "date", label: "Date.", date: true },
        { key: "mode", label: "Mode." },
        { key: "voucherNo", label: "Voucher No." },
        { key: "book", label: "Book." },
        { key: "partyName", label: "Party Name." },
        { key: "entryType", label: "Type." },
        { key: "narration", label: "Narration." },
        { key: "amount", label: "Amount.", align: "right", currency: true },
      ],
      rows,
      totalRow: {
        count: rows.length,
        totalAmount,
      },
    };
  }

  if (reportKey === "indirect-expense") {
    const includeInHouse = String(filters.inHouse ?? "true") !== "false";
    const includeJobWork = String(filters.jobWork ?? "true") !== "false";
    const includePurchase = String(filters.purchase ?? "true") !== "false";

    const [bankPays, cashPays, inventories, purchaseInvoices] = await Promise.all([
      prisma.bankVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Payment", "Advanced Payment"] },
          ...(dateRange ? { date: dateRange } : {}),
        },
        select: { date: true, amount: true },
      }),
      prisma.cashVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Payment", "Advanced Payment"] },
          ...(dateRange ? { date: dateRange } : {}),
        },
        select: { date: true, amount: true },
      }),
      includeInHouse
        ? prisma.productInventory.findMany({
            where: {
              userId,
              ...(dateRange ? { updatedAt: dateRange } : {}),
            },
            select: { availableStock: true, updatedAt: true },
          })
        : Promise.resolve([]),
      includeJobWork || includePurchase
        ? prisma.purchaseInvoice.findMany({
            where: {
              userId,
              ...(dateRange ? { invoiceDate: dateRange } : {}),
            },
            select: {
              invoiceDate: true,
              totalQuantity: true,
              supplier: { select: { accountHead: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    const toMonthInfo = (d) => {
      const dt = new Date(d);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth();
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      const label = `${dt.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${y}`;
      return { key, label };
    };

    const map = new Map();
    const ensureMonth = (d) => {
      const { key, label } = toMonthInfo(d);
      if (!map.has(key)) {
        map.set(key, {
          monthKey: key,
          month: label,
          totalExpense: 0,
          inHouseQty: 0,
          jobWorkQty: 0,
          purchaseQty: 0,
        });
      }
      return map.get(key);
    };

    if (dateRange?.gte && dateRange?.lte) {
      const cur = new Date(Date.UTC(dateRange.gte.getUTCFullYear(), dateRange.gte.getUTCMonth(), 1));
      const end = new Date(Date.UTC(dateRange.lte.getUTCFullYear(), dateRange.lte.getUTCMonth(), 1));
      while (cur <= end) {
        ensureMonth(cur);
        cur.setUTCMonth(cur.getUTCMonth() + 1);
      }
    }

    for (const v of [...bankPays, ...cashPays]) {
      const entry = ensureMonth(v.date);
      entry.totalExpense += Number(v.amount || 0);
    }

    for (const inv of inventories) {
      const entry = ensureMonth(inv.updatedAt);
      entry.inHouseQty += Number(inv.availableStock || 0);
    }

    for (const pi of purchaseInvoices) {
      const head = String(pi.supplier?.accountHead || "").toLowerCase();
      const isJobWork = head.includes("job work");
      if (isJobWork && !includeJobWork) continue;
      if (!isJobWork && !includePurchase) continue;
      const entry = ensureMonth(pi.invoiceDate);
      const qty = Number(pi.totalQuantity || 0);
      if (isJobWork) {
        entry.jobWorkQty += qty;
      } else {
        entry.purchaseQty += qty;
      }
    }

    const rows = Array.from(map.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map((r) => {
        const totalExpense = Math.round(r.totalExpense * 100) / 100;
        const totalStock =
          (includeInHouse ? r.inHouseQty : 0) +
          (includeJobWork ? r.jobWorkQty : 0) +
          (includePurchase ? r.purchaseQty : 0);
        const perPcsExpense = totalStock > 0 ? Math.round((totalExpense / totalStock) * 100) / 100 : 0;
        return {
          monthKey: r.monthKey,
          month: r.month,
          totalExpense,
          totalStock,
          perPcsExpense,
          inHouseQty: includeInHouse ? r.inHouseQty : 0,
          inHouseRate: includeInHouse && r.inHouseQty > 0 ? perPcsExpense : 0,
          jobWorkQty: includeJobWork ? r.jobWorkQty : 0,
          jobWorkRate: includeJobWork && r.jobWorkQty > 0 ? perPcsExpense : 0,
          purchaseQty: includePurchase ? r.purchaseQty : 0,
          purchaseRate: includePurchase && r.purchaseQty > 0 ? perPcsExpense : 0,
        };
      });

    return {
      reportKey,
      columns: [
        { key: "month", label: "Month" },
        { key: "totalExpense", label: "Total Expense", align: "right", currency: true },
        { key: "totalStock", label: "Total Stock", align: "right" },
        { key: "perPcsExpense", label: "Per Pcs Expense", align: "right", currency: true },
      ],
      rows,
      totalRow: {
        count: rows.length,
        totalExpense: Math.round(rows.reduce((s, r) => s + r.totalExpense, 0) * 100) / 100,
        totalStock: rows.reduce((s, r) => s + r.totalStock, 0),
      },
    };
  }

  // Ledger Book
  const [allParties, allEmployees] = await Promise.all([
    prisma.party.findMany({
      where: { userId, isActive: true },
      select: { id: true, partyName: true, accountCode: true, accountHead: true, openingBalance: true, balanceType: true },
      orderBy: { partyName: "asc" },
    }),
    prisma.employee.findMany({
      where: { userId, isActive: true },
      select: { id: true, fullName: true, employeeId: true, department: true },
      orderBy: { fullName: "asc" },
    }),
  ]);

  const ledgerOptions = [
    ...allParties.map((p) => ({
      value: `party:${p.id}`,
      label: p.partyName,
      code: p.accountCode || "-",
      ledgerType: p.accountHead || "Party",
      openingBalance: Number(p.openingBalance || 0),
      balanceType: p.balanceType || "Credit",
    })),
    ...allEmployees.map((e) => ({
      value: `emp:${e.id}`,
      label: e.fullName,
      code: e.employeeId || "-",
      ledgerType: "Employee",
      openingBalance: 0,
      balanceType: "Debit",
    })),
  ];

  if (!ledgerKey) {
    return {
      reportKey,
      ledgerOptions,
      accountInfo: null,
      columns: [],
      rows: [],
      totalRow: null,
    };
  }

  const selectedLedger = ledgerOptions.find((l) => l.value === ledgerKey);
  if (!selectedLedger) {
    return {
      reportKey,
      ledgerOptions,
      accountInfo: null,
      columns: [],
      rows: [],
      totalRow: null,
    };
  }

  const isEmp = selectedLedger.value.startsWith("emp:");
  const rawId = selectedLedger.value.replace(/^(party|emp):/, "");
  const nameLower = selectedLedger.label.trim().toLowerCase();
  const includeTax = String(taxInvoice) !== "false";
  const includeRetail = String(retailInvoice) !== "false";
  const matchesInvType = (invType) => {
    const t = String(invType || "Tax Invoice").toLowerCase();
    if (t.includes("retail")) return includeRetail;
    if (t.includes("tax")) return includeTax;
    return includeTax || includeRetail;
  };

  let txns = [];

  if (isEmp) {
    await ensureRemunerationSalaryTable();
    const [runs, bankVs, cashVs] = await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT "id", "endDate", "periodLabel", "items", "status"
         FROM "RemunerationSalaryReport"
         WHERE "userId" = $1
         ORDER BY "endDate" ASC`,
        userId
      ),
      prisma.bankVoucher.findMany({
        where: { userId, isDeleted: false, ...(dateRange ? { date: dateRange } : {}) },
        select: { date: true, voucherNo: true, refNo: true, entryType: true, partyName: true, narration: true, amount: true },
      }),
      prisma.cashVoucher.findMany({
        where: { userId, isDeleted: false, ...(dateRange ? { date: dateRange } : {}) },
        select: { date: true, voucherNo: true, refNo: true, entryType: true, partyName: true, narration: true, amount: true },
      }),
    ]);

    for (const run of runs) {
      const d = new Date(run.endDate);
      if (dateRange?.gte && d < dateRange.gte) continue;
      if (dateRange?.lte && d > dateRange.lte) continue;
      const items = Array.isArray(run.items) ? run.items : [];
      const match = items.find(
        (it) => it.id === rawId || String(it.fullName || "").trim().toLowerCase() === nameLower
      );
      if (match && Number(match.netPayable || 0) > 0) {
        txns.push({
          date: run.endDate,
          description: `${match.type === "salaried" ? "Salary" : "Remuneration"} ${run.periodLabel}`,
          referenceNo: "-",
          refNo: "",
          credit: Math.round(Number(match.netPayable || 0) * 100) / 100,
          debit: 0,
          remark: "-",
        });
      }
    }

    for (const v of [...bankVs.map((x) => ({ ...x, mode: "Bank" })), ...cashVs.map((x) => ({ ...x, mode: "Cash" }))]) {
      if (String(v.partyName || "").trim().toLowerCase() !== nameLower) continue;
      const isRec = v.entryType === "Receipt" || v.entryType === "Advance Receipt";
      txns.push({
        date: v.date,
        description: `${v.mode} ${v.entryType}`,
        referenceNo: String(v.voucherNo),
        refNo: v.refNo || "",
        credit: isRec ? Math.round(Number(v.amount || 0) * 100) / 100 : 0,
        debit: isRec ? 0 : Math.round(Number(v.amount || 0) * 100) / 100,
        remark: v.narration || "-",
      });
    }
  } else {
    const [salesInvs, prodInvs, matInvs, bankVs, cashVs] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
        select: { invoiceDate: true, invoiceNo: true, invoiceType: true, billingPartyName: true, partyId: true, netAmount: true },
      }),
      prisma.purchaseInvoice.findMany({
        where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
        select: { invoiceDate: true, invoiceNo: true, invoiceType: true, challanNo: true, billingPartyName: true, supplierId: true, netAmount: true },
      }),
      prisma.materialPurchaseInvoice.findMany({
        where: { userId, ...(dateRange ? { invoiceDate: dateRange } : {}) },
        select: { invoiceDate: true, invoiceNo: true, invoiceType: true, partyBillNo: true, supplierName: true, supplierId: true, netAmount: true },
      }),
      prisma.bankVoucher.findMany({
        where: { userId, isDeleted: false, ...(dateRange ? { date: dateRange } : {}) },
        select: { date: true, voucherNo: true, refNo: true, entryType: true, partyId: true, partyName: true, narration: true, amount: true },
      }),
      prisma.cashVoucher.findMany({
        where: { userId, isDeleted: false, ...(dateRange ? { date: dateRange } : {}) },
        select: { date: true, voucherNo: true, refNo: true, entryType: true, partyId: true, partyName: true, narration: true, amount: true },
      }),
    ]);

    for (const i of salesInvs) {
      const match = i.partyId === rawId || String(i.billingPartyName || "").trim().toLowerCase() === nameLower;
      if (!match || !matchesInvType(i.invoiceType)) continue;
      txns.push({
        date: i.invoiceDate,
        description: `Sales (${i.invoiceType || "Tax Invoice"})`,
        referenceNo: i.invoiceNo,
        refNo: "",
        credit: 0,
        debit: Math.round(Number(i.netAmount || 0) * 100) / 100,
        remark: "-",
      });
    }

    for (const i of prodInvs) {
      const match = i.supplierId === rawId || String(i.billingPartyName || "").trim().toLowerCase() === nameLower;
      if (!match || !matchesInvType(i.invoiceType)) continue;
      txns.push({
        date: i.invoiceDate,
        description: `Purchase (${i.invoiceType || "Tax Invoice"})`,
        referenceNo: i.invoiceNo,
        refNo: i.challanNo || "",
        credit: Math.round(Number(i.netAmount || 0) * 100) / 100,
        debit: 0,
        remark: "-",
      });
    }

    for (const i of matInvs) {
      const match = i.supplierId === rawId || String(i.supplierName || "").trim().toLowerCase() === nameLower;
      if (!match || !matchesInvType(i.invoiceType)) continue;
      txns.push({
        date: i.invoiceDate,
        description: `Material Purchase (${i.invoiceType || "Tax Invoice"})`,
        referenceNo: i.invoiceNo,
        refNo: i.partyBillNo || "",
        credit: Math.round(Number(i.netAmount || 0) * 100) / 100,
        debit: 0,
        remark: "-",
      });
    }

    for (const v of [...bankVs.map((x) => ({ ...x, mode: "Bank" })), ...cashVs.map((x) => ({ ...x, mode: "Cash" }))]) {
      const match = v.partyId === rawId || String(v.partyName || "").trim().toLowerCase() === nameLower;
      if (!match) continue;
      const isRec = v.entryType === "Receipt" || v.entryType === "Advance Receipt";
      txns.push({
        date: v.date,
        description: `${v.mode} ${v.entryType}`,
        referenceNo: String(v.voucherNo),
        refNo: v.refNo || "",
        credit: isRec ? Math.round(Number(v.amount || 0) * 100) / 100 : 0,
        debit: isRec ? 0 : Math.round(Number(v.amount || 0) * 100) / 100,
        remark: v.narration || "-",
      });
    }
  }

  txns.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const openingSigned =
    selectedLedger.openingBalance * (selectedLedger.balanceType === "Debit" ? -1 : 1);
  let running = openingSigned;

  const formatBalLabel = (val) => {
    const abs = Math.abs(val).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `₹ ${abs} ${val >= 0 ? "Cr." : "Dr."}`;
  };

  const openingBalText = `₹ ${Math.abs(selectedLedger.openingBalance).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${selectedLedger.balanceType === "Credit" ? "Cr." : "Dr."}`;

  const rows = [
    {
      date: null,
      description: "Opening Balance",
      referenceNo: "-",
      refNo: "-",
      credit: 0,
      debit: 0,
      balanceText: formatBalLabel(running),
      remark: "-",
    },
    ...txns.map((t) => {
      running = Math.round((running + t.credit - t.debit) * 100) / 100;
      return {
        ...t,
        balanceText: formatBalLabel(running),
      };
    }),
  ];

  const totalCredit = Math.round(txns.reduce((s, r) => s + r.credit, 0) * 100) / 100;
  const totalDebit = Math.round(txns.reduce((s, r) => s + r.debit, 0) * 100) / 100;

  return {
    reportKey,
    ledgerOptions,
    accountInfo: {
      accountName: selectedLedger.label,
      accountCode: selectedLedger.code,
      ledgerType: selectedLedger.ledgerType,
      openingBalanceText: openingBalText,
    },
    columns: [],
    rows,
    totalRow: {
      count: rows.length,
      totalCredit,
      totalDebit,
    },
  };
};
