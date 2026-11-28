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

export const getRemunerationSalaryReportRepo = async (userId, filters = {}) => {
  const { search = "", status = "All", page = 1, limit = 20 } = filters;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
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
  if (missingCost === "MissingCost") {
    allRows = allRows.filter((r) => r.missingCost);
  } else if (missingCost === "WithCost") {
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
  } = filters;
  const q = String(search || "").trim().toLowerCase();
  const dateRange = parseDateRange(startDate, endDate);

  const [prodInvs, matInvs] = await Promise.all([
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
  ]);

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
    const withTds = combined.filter((r) => r.tds > 0);
    if (withTds.length > 0) combined = withTds;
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

  const parties = Array.from(partyMap.values()).sort((a, b) => b.netAmount - a.netAmount);
  const grandTotal = {
    partyCount: parties.length,
    qty: parties.reduce((s, p) => s + p.qty, 0),
    taxableAmount: parties.reduce((s, p) => s + p.taxableAmount, 0),
    sgst: parties.reduce((s, p) => s + p.sgst, 0),
    cgst: parties.reduce((s, p) => s + p.cgst, 0),
    igst: parties.reduce((s, p) => s + p.igst, 0),
    beforeTds: parties.reduce((s, p) => s + p.beforeTds, 0),
    tds: parties.reduce((s, p) => s + p.tds, 0),
    netAmount: parties.reduce((s, p) => s + p.netAmount, 0),
    paidAmount: parties.reduce((s, p) => s + p.paidAmount, 0),
    balanceAmount: parties.reduce((s, p) => s + p.balanceAmount, 0),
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
  const { search = "", status = "All", startDate = "", endDate = "", page = 1, limit = 20 } = filters;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const q = String(search || "").trim();
  const dateRange = parseDateRange(startDate, endDate);

  const where = { userId };
  if (dateRange) where.invoiceDate = dateRange;
  if (status && status !== "All") where.invoiceType = status;
  if (q) {
    where.OR = [
      { invoiceNo: { contains: q, mode: "insensitive" } },
      { billingPartyName: { contains: q, mode: "insensitive" } },
      { challanNo: { contains: q, mode: "insensitive" } },
    ];
  }

  const [invoices, total, agg] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      orderBy: { invoiceDate: "desc" },
      skip: (pageNum - 1) * limitNum,
      take: limitNum,
    }),
    prisma.salesInvoice.count({ where }),
    prisma.salesInvoice.aggregate({
      where,
      _sum: { amountBeforeTax: true, totalGst: true, netAmount: true, receivedAmount: true },
    }),
  ]);

  const rows = invoices.map((inv) => ({
    id: inv.id,
    date: inv.invoiceDate,
    invoiceNo: inv.invoiceNo,
    invoiceType: inv.invoiceType,
    partyName: inv.billingPartyName,
    qty: Number(inv.totalQuantity || 0),
    taxableAmount: Number(inv.amountBeforeTax || 0),
    totalGst: Number(inv.totalGst || 0),
    netAmount: Number(inv.netAmount || 0),
    receivedAmount: Number(inv.receivedAmount || 0),
    status: inv.status || "Generated",
  }));

  return {
    kpis: {
      totalInvoices: total,
      totalTaxable: Number(agg._sum.amountBeforeTax || 0),
      totalGst: Number(agg._sum.totalGst || 0),
      netAmount: Number(agg._sum.netAmount || 0),
    },
    rows,
    total,
    page: pageNum,
    limit: limitNum,
  };
};
