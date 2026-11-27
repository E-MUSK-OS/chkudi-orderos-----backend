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

export const getNextMaterialPurchaseDebitNoteNoRepo = async (userId, prefixType = "DN") => {
  const fy = getFinancialYearString();
  const prefix = `${prefixType}/${fy}/`;
  const existing = await prisma.materialPurchaseDebitNote.findMany({
    where: { userId, debitNoteNo: { startsWith: prefix } },
    select: { debitNoteNo: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const suffix = row.debitNoteNo.slice(prefix.length);
    const num = parseInt(suffix, 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  return `${prefix}${maxNum + 1}`;
};

function normalizeDebitNoteItem(it, idx) {
  const qty = Number(it.qty) || 0;
  const rate = Number(it.rate) || 0;
  const amount = Math.round(qty * rate * 100) / 100;
  const discPercent = Number(it.discPercent) || 0;
  const discAmount =
    it.discAmount !== undefined && it.discAmount !== null && Number(it.discAmount) > 0 && discPercent === 0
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
    materialId: it.materialId ? String(it.materialId) : null,
    sku: String(it.sku || "").trim(),
    hsnCode: it.hsnCode ? String(it.hsnCode).trim() : null,
    refInvoiceId: it.refInvoiceId ? String(it.refInvoiceId) : null,
    refInvoiceNo: it.refInvoiceNo ? String(it.refInvoiceNo).trim() : null,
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
    rollDetails: Array.isArray(it.rollDetails) ? it.rollDetails : [],
  };
}

function computeDebitNoteTotals(normalizedItems, data) {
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
  const roundOffValue = Number(data.roundOffValue) || 0;

  const netAmount =
    Math.round((afterTaxAmount - tdsAmount + tcsAmount + otherExpense + roundOffValue) * 100) / 100;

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
  };
}

async function syncLinkedMaterialInvoices(tx, userId, invoiceIds = []) {
  const uniqueIds = Array.from(new Set((invoiceIds || []).filter(Boolean)));
  for (const invId of uniqueIds) {
    const inv = await tx.materialPurchaseInvoice.findFirst({
      where: { id: invId, userId },
    });
    if (!inv) continue;

    const dnItems = await tx.materialPurchaseDebitNoteItem.findMany({
      where: {
        refInvoiceId: invId,
        debitNote: { userId },
      },
      include: {
        debitNote: { select: { debitNoteType: true } },
      },
    });

    let debitNoteAmount = 0;
    let discDebitNoteAmount = 0;
    for (const item of dnItems) {
      if (item.debitNote?.debitNoteType === "Discount") {
        discDebitNoteAmount += Number(item.netAmount) || 0;
      } else {
        debitNoteAmount += Number(item.netAmount) || 0;
      }
    }
    debitNoteAmount = Math.round(debitNoteAmount * 100) / 100;
    discDebitNoteAmount = Math.round(discDebitNoteAmount * 100) / 100;

    const balanceAmount =
      Math.round(
        Math.max(
          0,
          Number(inv.netAmount || 0) -
            debitNoteAmount -
            discDebitNoteAmount -
            Number(inv.paidAmount || 0)
        ) * 100
      ) / 100;

    const paymentStatus =
      balanceAmount <= 0 && Number(inv.netAmount || 0) > 0
        ? "Paid"
        : Number(inv.paidAmount || 0) > 0
        ? "Partial"
        : "Due";

    const dnStatus = debitNoteAmount > 0 || discDebitNoteAmount > 0 ? "Issued" : "Pending";

    await tx.materialPurchaseInvoice.update({
      where: { id: invId },
      data: {
        debitNoteAmount,
        discDebitNoteAmount,
        balanceAmount,
        paymentStatus,
        dnStatus,
      },
    });
  }
}

export const createMaterialPurchaseDebitNoteRepo = async (userId, data, items = []) => {
  const normalizedItems = items.map(normalizeDebitNoteItem).filter((it) => it.sku);
  const totals = computeDebitNoteTotals(normalizedItems, data);
  const linkedInvoiceIds = normalizedItems.map((it) => it.refInvoiceId).filter(Boolean);

  return await prisma.$transaction(async (tx) => {
    const created = await tx.materialPurchaseDebitNote.create({
      data: {
        userId,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || "Supplier",
        contactNo: data.contactNo || null,
        debitNoteNo: data.debitNoteNo,
        debitNoteDate: parseDateOrFallback(data.debitNoteDate, new Date()),
        debitNoteType: data.debitNoteType || "Return",
        invoiceType: data.invoiceType || "URD Tax Invoice",
        partyBillNo: data.partyBillNo ? String(data.partyBillNo).trim() : null,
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

    await syncLinkedMaterialInvoices(tx, userId, linkedInvoiceIds);
    return created;
  });
};

export const findMaterialPurchaseDebitNotesRepo = async (userId, filters = {}) => {
  const {
    ids,
    search,
    supplier,
    debitNoteNo,
    debitNoteType,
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
    if (idList.length > 0) where.id = { in: idList };
  }
  if (supplier && String(supplier).trim()) {
    where.supplierName = { contains: String(supplier).trim(), mode: "insensitive" };
  }
  if (debitNoteNo && String(debitNoteNo).trim()) {
    where.debitNoteNo = { contains: String(debitNoteNo).trim(), mode: "insensitive" };
  }
  if (debitNoteType && debitNoteType !== "All") {
    where.debitNoteType = debitNoteType;
  }
  if (invoiceType && invoiceType !== "All") {
    where.invoiceType = invoiceType;
  }
  if (material && material !== "All" && String(material).trim()) {
    where.items = { some: { sku: { contains: String(material).trim(), mode: "insensitive" } } };
  }
  if (startDate || endDate) {
    where.debitNoteDate = {};
    const parsedStart = parseDateOrFallback(startDate);
    const parsedEnd = parseDateOrFallback(endDate);
    if (parsedStart) where.debitNoteDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.debitNoteDate.lte = endOfDay;
    }
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { debitNoteNo: { contains: q, mode: "insensitive" } },
      { supplierName: { contains: q, mode: "insensitive" } },
      { invoiceType: { contains: q, mode: "insensitive" } },
      { preparedBy: { contains: q, mode: "insensitive" } },
      { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
      { items: { some: { refInvoiceNo: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(5000, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [debitNotes, total, agg] = await Promise.all([
    prisma.materialPurchaseDebitNote.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
      orderBy: [{ debitNoteDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.materialPurchaseDebitNote.count({ where }),
    prisma.materialPurchaseDebitNote.aggregate({
      where,
      _sum: {
        totalQty: true,
        netAmount: true,
      },
    }),
  ]);

  return {
    debitNotes,
    total,
    sumTotalQty: agg._sum.totalQty || 0,
    sumNetAmount: agg._sum.netAmount || 0,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMaterialPurchaseDebitNoteByIdRepo = async (id, userId) => {
  return await prisma.materialPurchaseDebitNote.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const findSupplierMaterialInvoicesForDnRepo = async (userId, supplierId) => {
  if (!supplierId) return [];
  return await prisma.materialPurchaseInvoice.findMany({
    where: { userId, supplierId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
    },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
};

export const updateMaterialPurchaseDebitNoteRepo = async (id, userId, data, items) => {
  const existing = await prisma.materialPurchaseDebitNote.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!existing) throw new Error("Material Purchase Debit Note not found.");

  const prevInvoiceIds = existing.items.map((it) => it.refInvoiceId).filter(Boolean);
  const normalizedItems = Array.isArray(items)
    ? items.map(normalizeDebitNoteItem).filter((it) => it.sku)
    : existing.items.map(normalizeDebitNoteItem);

  const totals = computeDebitNoteTotals(normalizedItems, { ...existing, ...data });
  const nextInvoiceIds = normalizedItems.map((it) => it.refInvoiceId).filter(Boolean);

  return await prisma.$transaction(async (tx) => {
    await tx.materialPurchaseDebitNoteItem.deleteMany({ where: { debitNoteId: id } });

    const updated = await tx.materialPurchaseDebitNote.update({
      where: { id },
      data: {
        supplierId: data.supplierId !== undefined ? data.supplierId : existing.supplierId,
        supplierName: data.supplierName ?? existing.supplierName,
        contactNo: data.contactNo !== undefined ? data.contactNo : existing.contactNo,
        debitNoteNo: data.debitNoteNo || existing.debitNoteNo,
        debitNoteDate: data.debitNoteDate
          ? parseDateOrFallback(data.debitNoteDate, existing.debitNoteDate)
          : existing.debitNoteDate,
        debitNoteType: data.debitNoteType ?? existing.debitNoteType,
        invoiceType: data.invoiceType ?? existing.invoiceType,
        partyBillNo: data.partyBillNo !== undefined ? (data.partyBillNo ? String(data.partyBillNo).trim() : null) : existing.partyBillNo,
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

    await syncLinkedMaterialInvoices(tx, userId, [...prevInvoiceIds, ...nextInvoiceIds]);
    return updated;
  });
};

export const deleteMaterialPurchaseDebitNoteRepo = async (id, userId) => {
  const existing = await prisma.materialPurchaseDebitNote.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!existing) throw new Error("Material Purchase Debit Note not found.");

  const prevInvoiceIds = existing.items.map((it) => it.refInvoiceId).filter(Boolean);

  await prisma.$transaction(async (tx) => {
    await tx.materialPurchaseDebitNote.delete({ where: { id } });
    await syncLinkedMaterialInvoices(tx, userId, prevInvoiceIds);
  });

  return { id };
};
