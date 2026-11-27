import prisma from "../config/prisma.js";

function getFinancialYearString(date = new Date()) {
  const month = date.getMonth();
  const year = date.getFullYear();
  const startYear = month >= 3 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function parseDateOrFallback(dateVal, fallback = null) {
  if (!dateVal) return fallback;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? fallback : dateVal;
  const s = String(dateVal).trim();
  if (!s) return fallback;
  const ddmmyyyy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (ddmmyyyy) {
    const d = new Date(Date.UTC(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]) - 1, Number(ddmmyyyy[1])));
    return isNaN(d.getTime()) ? fallback : d;
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? fallback : parsed;
}

export const getNextMaterialPurchaseInvoiceNoRepo = async (userId) => {
  const fy = getFinancialYearString();
  const prefix = `PI/${fy}/`;
  const existing = await prisma.materialPurchaseInvoice.findMany({
    where: { userId, invoiceNo: { startsWith: prefix } },
    select: { invoiceNo: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const suffix = row.invoiceNo.slice(prefix.length);
    const num = parseInt(suffix, 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  return `${prefix}${maxNum + 1}`;
};

function normalizeInvoiceItem(it, idx) {
  const qty = Number(it.qty) || 0;
  const rate = Number(it.rate) || 0;
  const amount = Math.round(qty * rate * 100) / 100;
  const discPercent = Number(it.discPercent) || 0;
  const discAmount =
    it.discAmount !== undefined && it.discAmount !== null && discPercent === 0
      ? Number(it.discAmount) || 0
      : Math.round(amount * (discPercent / 100) * 100) / 100;
  const taxableAmount = Math.round(Math.max(0, amount - discAmount) * 100) / 100;
  const sgstPercent = Number(it.sgstPercent) || 0;
  const cgstPercent = Number(it.cgstPercent) || 0;
  const igstPercent = Number(it.igstPercent) || 0;
  const sgstAmount = Math.round(taxableAmount * (sgstPercent / 100) * 100) / 100;
  const cgstAmount = Math.round(taxableAmount * (cgstPercent / 100) * 100) / 100;
  const igstAmount = Math.round(taxableAmount * (igstPercent / 100) * 100) / 100;
  const netAmount =
    Math.round((taxableAmount + sgstAmount + cgstAmount + igstAmount) * 100) / 100;

  return {
    itemNo: Number(it.itemNo) || idx + 1,
    challanId: it.challanId ? String(it.challanId) : null,
    challanNo: it.challanNo ? String(it.challanNo) : null,
    materialId: it.materialId ? String(it.materialId) : null,
    sku: String(it.sku || "").trim(),
    partySku: it.partySku ? String(it.partySku).trim() : null,
    hsnCode: it.hsnCode ? String(it.hsnCode).trim() : null,
    qty,
    unit: it.unit ? String(it.unit).trim() : "Pcs",
    rate,
    amount,
    discPercent,
    discAmount,
    taxableAmount,
    sgstPercent,
    sgstAmount,
    cgstPercent,
    cgstAmount,
    igstPercent,
    igstAmount,
    netAmount,
  };
}

function computeInvoiceTotals(normalizedItems, data) {
  const totalQty = normalizedItems.reduce((s, r) => s + r.qty, 0);
  const grossAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const discountAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.discAmount, 0) * 100) / 100;
  const beforeTaxAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.taxableAmount, 0) * 100) / 100;
  const sgstAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.sgstAmount, 0) * 100) / 100;
  const cgstAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.cgstAmount, 0) * 100) / 100;
  const igstAmount =
    Math.round(normalizedItems.reduce((s, r) => s + r.igstAmount, 0) * 100) / 100;
  const afterTaxAmount =
    Math.round((beforeTaxAmount + sgstAmount + cgstAmount + igstAmount) * 100) / 100;

  const tdsPercent = Number(data.tdsPercent) || 0;
  const tdsAmount = Math.round(beforeTaxAmount * (tdsPercent / 100) * 100) / 100;
  const tcsPercent = Number(data.tcsPercent) || 0;
  const tcsAmount = Math.round(afterTaxAmount * (tcsPercent / 100) * 100) / 100;
  const otherExpenses = Array.isArray(data.otherExpenses)
    ? data.otherExpenses
        .map((e, idx) => ({
          itemNo: Number(e.itemNo) || idx + 1,
          expenseName: String(e.expenseName || "").trim(),
          amount: Number(e.amount) || 0,
        }))
        .filter((e) => e.expenseName || e.amount > 0)
    : [];
  const otherExpense =
    otherExpenses.length > 0
      ? Math.round(otherExpenses.reduce((s, e) => s + e.amount, 0) * 100) / 100
      : Number(data.otherExpense) || 0;
  const roundOff = Number(data.roundOff) || 0;
  const roundOffValue = Number(data.roundOffValue ?? roundOff) || 0;
  const netAmount =
    Math.round((afterTaxAmount - tdsAmount + tcsAmount + otherExpense + roundOffValue) * 100) /
    100;

  const debitNoteAmount = Number(data.debitNoteAmount) || 0;
  const discDebitNoteAmount = Number(data.discDebitNoteAmount) || 0;
  const paidAmount = Number(data.paidAmount) || 0;
  const balanceAmount =
    Math.round(
      Math.max(0, netAmount - debitNoteAmount - discDebitNoteAmount - paidAmount) * 100
    ) / 100;
  const paymentStatus =
    balanceAmount <= 0 && netAmount > 0
      ? "Paid"
      : paidAmount > 0
      ? "Partial"
      : "Due";
  const dnStatus =
    debitNoteAmount > 0 || discDebitNoteAmount > 0 ? "Issued" : "Pending";

  return {
    totalQty,
    grossAmount,
    discountAmount,
    beforeTaxAmount,
    sgstAmount,
    cgstAmount,
    igstAmount,
    afterTaxAmount,
    tdsPercent,
    tdsAmount,
    tcsPercent,
    tcsAmount,
    otherExpense,
    otherExpenses,
    roundOff,
    roundOffValue,
    netAmount,
    debitNoteAmount,
    discDebitNoteAmount,
    paidAmount,
    balanceAmount,
    paymentStatus,
    dnStatus,
  };
}

async function syncLinkedMaterialChallans(tx, userId, challanIdsToInvoice = [], challanIdsToReset = []) {
  const uniqueInvoice = Array.from(new Set((challanIdsToInvoice || []).filter(Boolean)));
  const uniqueReset = Array.from(
    new Set((challanIdsToReset || []).filter((id) => id && !uniqueInvoice.includes(id)))
  );

  if (uniqueInvoice.length > 0) {
    await tx.materialPurchaseChallan.updateMany({
      where: { userId, id: { in: uniqueInvoice } },
      data: { invoiceStatus: "Invoiced" },
    });
  }

  for (const chId of uniqueReset) {
    const remaining = await tx.materialPurchaseInvoiceItem.count({
      where: { challanId: chId, invoice: { userId } },
    });
    await tx.materialPurchaseChallan.updateMany({
      where: { userId, id: chId },
      data: { invoiceStatus: remaining > 0 ? "Invoiced" : "Pending" },
    });
  }
}

export const createMaterialPurchaseInvoiceRepo = async (userId, data, items = []) => {
  const normalizedItems = items.map(normalizeInvoiceItem).filter((it) => it.sku);
  const totals = computeInvoiceTotals(normalizedItems, data);

  const challanIds = Array.from(
    new Set([
      ...(Array.isArray(data.challanIds) ? data.challanIds : []),
      ...normalizedItems.map((it) => it.challanId).filter(Boolean),
    ])
  );

  return await prisma.$transaction(async (tx) => {
    const created = await tx.materialPurchaseInvoice.create({
      data: {
        userId,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || "Supplier",
        contactNo: data.contactNo || null,
        invoiceNo: data.invoiceNo,
        invoiceDate: parseDateOrFallback(data.invoiceDate, new Date()),
        invoiceType: data.invoiceType || "Tax Invoice",
        partyBillNo: data.partyBillNo || null,
        partyChallanNo: data.partyChallanNo || null,
        challanIds,
        brokerName: data.brokerName || null,
        consigneeName: data.consigneeName || null,
        preparedBy: data.preparedBy || null,
        remarks: data.remarks || null,
        ...totals,
        items: { create: normalizedItems },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });

    await syncLinkedMaterialChallans(tx, userId, challanIds, []);
    return created;
  });
};

export const findMaterialPurchaseInvoicesRepo = async (userId, filters = {}) => {
  const {
    ids,
    search,
    party,
    partyChallanNo,
    partyBillNo,
    invoiceType,
    material,
    startDate,
    endDate,
    page = 1,
    limit = 20,
  } = filters;

  const where = { userId };

  if (ids) {
    const idList = Array.isArray(ids)
      ? ids.map((id) => String(id).trim()).filter(Boolean)
      : String(ids)
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);
    if (idList.length > 0) {
      where.id = { in: idList };
    }
  }
  if (party && String(party).trim()) {
    where.supplierName = { contains: String(party).trim(), mode: "insensitive" };
  }
  if (partyChallanNo && String(partyChallanNo).trim()) {
    where.partyChallanNo = { contains: String(partyChallanNo).trim(), mode: "insensitive" };
  }
  if (partyBillNo && String(partyBillNo).trim()) {
    where.partyBillNo = { contains: String(partyBillNo).trim(), mode: "insensitive" };
  }
  if (invoiceType && invoiceType !== "All") {
    where.invoiceType = invoiceType;
  }
  if (material && material !== "All" && String(material).trim()) {
    where.items = { some: { sku: { contains: String(material).trim(), mode: "insensitive" } } };
  }
  if (startDate || endDate) {
    where.invoiceDate = {};
    const parsedStart = parseDateOrFallback(startDate);
    const parsedEnd = parseDateOrFallback(endDate);
    if (parsedStart) where.invoiceDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.invoiceDate.lte = endOfDay;
    }
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { invoiceNo: { contains: q, mode: "insensitive" } },
      { partyBillNo: { contains: q, mode: "insensitive" } },
      { partyChallanNo: { contains: q, mode: "insensitive" } },
      { supplierName: { contains: q, mode: "insensitive" } },
      { brokerName: { contains: q, mode: "insensitive" } },
      { preparedBy: { contains: q, mode: "insensitive" } },
      { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(5000, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [invoices, total, agg] = await Promise.all([
    prisma.materialPurchaseInvoice.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
      orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.materialPurchaseInvoice.count({ where }),
    prisma.materialPurchaseInvoice.aggregate({
      where,
      _sum: {
        totalQty: true,
        netAmount: true,
        debitNoteAmount: true,
        discDebitNoteAmount: true,
        paidAmount: true,
        balanceAmount: true,
      },
    }),
  ]);

  return {
    invoices,
    total,
    sumTotalQty: agg._sum.totalQty || 0,
    sumNetAmount: agg._sum.netAmount || 0,
    sumDebitNoteAmount: agg._sum.debitNoteAmount || 0,
    sumDiscDebitNoteAmount: agg._sum.discDebitNoteAmount || 0,
    sumPaidAmount: agg._sum.paidAmount || 0,
    sumBalanceAmount: agg._sum.balanceAmount || 0,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMaterialPurchaseInvoiceByIdRepo = async (id, userId) => {
  return await prisma.materialPurchaseInvoice.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const findSupplierPendingMaterialChallansRepo = async (userId, supplierId) => {
  if (!supplierId) return [];
  return await prisma.materialPurchaseChallan.findMany({
    where: {
      userId,
      supplierId,
      invoiceStatus: "Pending",
    },
    include: {
      items: { orderBy: { itemNo: "asc" } },
    },
    orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }],
  });
};

export const updateMaterialPurchaseInvoiceRepo = async (id, userId, data, items) => {
  const existing = await prisma.materialPurchaseInvoice.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!existing) throw new Error("Material Purchase Invoice not found.");

  const prevChallanIds = Array.from(
    new Set([
      ...(Array.isArray(existing.challanIds) ? existing.challanIds : []),
      ...existing.items.map((it) => it.challanId).filter(Boolean),
    ])
  );

  const normalizedItems = Array.isArray(items)
    ? items.map(normalizeInvoiceItem).filter((it) => it.sku)
    : existing.items.map(normalizeInvoiceItem);

  const totals = computeInvoiceTotals(normalizedItems, { ...existing, ...data });

  const nextChallanIds = Array.from(
    new Set([
      ...(Array.isArray(data.challanIds) ? data.challanIds : []),
      ...normalizedItems.map((it) => it.challanId).filter(Boolean),
    ])
  );

  return await prisma.$transaction(async (tx) => {
    await tx.materialPurchaseInvoiceItem.deleteMany({ where: { invoiceId: id } });

    const updated = await tx.materialPurchaseInvoice.update({
      where: { id },
      data: {
        supplierId: data.supplierId !== undefined ? data.supplierId : existing.supplierId,
        supplierName: data.supplierName ?? existing.supplierName,
        contactNo: data.contactNo !== undefined ? data.contactNo : existing.contactNo,
        invoiceNo: data.invoiceNo || existing.invoiceNo,
        invoiceDate: data.invoiceDate
          ? parseDateOrFallback(data.invoiceDate, existing.invoiceDate)
          : existing.invoiceDate,
        invoiceType: data.invoiceType ?? existing.invoiceType,
        partyBillNo: data.partyBillNo !== undefined ? data.partyBillNo : existing.partyBillNo,
        partyChallanNo:
          data.partyChallanNo !== undefined ? data.partyChallanNo : existing.partyChallanNo,
        challanIds: nextChallanIds,
        brokerName: data.brokerName !== undefined ? data.brokerName : existing.brokerName,
        consigneeName:
          data.consigneeName !== undefined ? data.consigneeName : existing.consigneeName,
        preparedBy: data.preparedBy !== undefined ? data.preparedBy : existing.preparedBy,
        remarks: data.remarks !== undefined ? data.remarks : existing.remarks,
        ...totals,
        items: { create: normalizedItems },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });

    await syncLinkedMaterialChallans(tx, userId, nextChallanIds, prevChallanIds);
    return updated;
  });
};

export const deleteMaterialPurchaseInvoiceRepo = async (id, userId) => {
  const existing = await prisma.materialPurchaseInvoice.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!existing) throw new Error("Material Purchase Invoice not found.");

  const prevChallanIds = Array.from(
    new Set([
      ...(Array.isArray(existing.challanIds) ? existing.challanIds : []),
      ...existing.items.map((it) => it.challanId).filter(Boolean),
    ])
  );

  await prisma.$transaction(async (tx) => {
    await tx.materialPurchaseInvoice.delete({ where: { id } });
    await syncLinkedMaterialChallans(tx, userId, [], prevChallanIds);
  });

  return { id };
};
