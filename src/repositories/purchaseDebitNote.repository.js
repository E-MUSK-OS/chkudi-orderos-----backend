import prisma from "../config/prisma.js";

/**
 * Purchase Debit Note repository
 */
function parseDateOrFallback(val, fallback) {
  if (!val) return fallback;
  const d = new Date(val);
  return isNaN(d.getTime()) ? fallback : d;
}

export const getNextPurchaseDebitNoteNoRepo = async (userId) => {
  const existing = await prisma.purchaseDebitNote.findMany({
    where: { userId },
    select: { debitNoteNo: true },
  });

  let maxSeq = 0;
  for (const dn of existing) {
    if (!dn.debitNoteNo) continue;
    const match = dn.debitNoteNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `DN/2026-2027/${maxSeq + 1}`;
};

function computeTotals(data, items) {
  const totalQuantity = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  const totalAmount =
    Math.round(
      items.reduce(
        (sum, it) => sum + (Number(it.amount) || (Number(it.quantity) || 0) * (Number(it.rate) || 0)),
        0
      ) * 100
    ) / 100;
  const totalDiscount =
    Math.round(items.reduce((sum, it) => sum + (Number(it.discountAmount) || 0), 0) * 100) / 100;
  const amountBeforeTax =
    Math.round(items.reduce((sum, it) => sum + (Number(it.taxableAmount) || 0), 0) * 100) / 100;
  const sgstAmount =
    Math.round(items.reduce((sum, it) => sum + (Number(it.sgstAmount) || 0), 0) * 100) / 100;
  const cgstAmount =
    Math.round(items.reduce((sum, it) => sum + (Number(it.cgstAmount) || 0), 0) * 100) / 100;
  const igstAmount =
    Math.round(items.reduce((sum, it) => sum + (Number(it.igstAmount) || 0), 0) * 100) / 100;
  const totalGst = Math.round((sgstAmount + cgstAmount + igstAmount) * 100) / 100;
  const amountAfterTax = Math.round((amountBeforeTax + totalGst) * 100) / 100;

  const tdsPercent = Number(data.tdsPercent) || 0;
  const tdsAmount =
    data.tdsAmount !== undefined
      ? Number(data.tdsAmount) || 0
      : Math.round(amountBeforeTax * (tdsPercent / 100) * 100) / 100;

  const tcsPercent = Number(data.tcsPercent) || 0;
  const tcsAmount =
    data.tcsAmount !== undefined
      ? Number(data.tcsAmount) || 0
      : Math.round(amountBeforeTax * (tcsPercent / 100) * 100) / 100;

  const otherExpense = Number(data.otherExpense) || 0;
  const netBeforeRoundOff =
    Math.round((amountAfterTax + otherExpense + tcsAmount - tdsAmount) * 100) / 100;

  const roundOff =
    typeof data.roundOff === "number"
      ? data.roundOff
      : Math.round((Math.round(netBeforeRoundOff) - netBeforeRoundOff) * 100) / 100;

  const netAmount =
    typeof data.netAmount === "number" && data.netAmount > 0
      ? data.netAmount
      : Math.round((netBeforeRoundOff + roundOff) * 100) / 100;

  return {
    totalQuantity,
    totalAmount,
    totalDiscount,
    amountBeforeTax,
    sgstAmount,
    cgstAmount,
    igstAmount,
    totalGst,
    amountAfterTax,
    tdsPercent,
    tdsAmount,
    tcsPercent,
    tcsAmount,
    otherExpense,
    roundOff,
    netAmount,
  };
}

export const createPurchaseDebitNoteRepo = async (userId, data, items) => {
  const totals = computeTotals(data, items);
  const rawSupplierId = data.supplierId || data.partyId || null;
  const supplierId = rawSupplierId && rawSupplierId !== "temp" ? rawSupplierId : null;

  return await prisma.purchaseDebitNote.create({
    data: {
      userId,
      supplierId,
      debitNoteType: data.debitNoteType || "Return",
      invoiceType: data.invoiceType || "Tax Invoice",
      debitNoteNo: data.debitNoteNo,
      debitNoteDate: parseDateOrFallback(data.debitNoteDate, new Date()),
      partyGstn: data.partyGstn || null,
      stateCode: data.stateCode || null,
      billingPartyName: data.billingPartyName,
      billingAddress: data.billingAddress || null,
      billingCity: data.billingCity || null,
      billingState: data.billingState || null,
      billingPincode: data.billingPincode || null,
      billingMobile: data.billingMobile || null,
      preparedBy: data.preparedBy || "TOPLOT CK",
      remarks: data.remarks || null,
      otherExpenses: Array.isArray(data.otherExpenses) ? data.otherExpenses : [],
      ...totals,
      status: data.status || "Generated",
      items: {
        create: items.map((it, idx) => ({
          itemNo: it.itemNo || idx + 1,
          sku: it.sku,
          particular: it.particular || it.sku,
          refInvoiceNo: it.refInvoiceNo || null,
          size: it.size || null,
          lotNo: it.lotNo || null,
          hsn: it.hsn || null,
          quantity: Number(it.quantity) || 1,
          rate: Number(it.rate) || 0,
          amount: Number(it.amount) || (Number(it.quantity) || 1) * (Number(it.rate) || 0),
          discountPercent: Number(it.discountPercent) || 0,
          discountAmount: Number(it.discountAmount) || 0,
          taxableAmount: Number(it.taxableAmount) || 0,
          sgstRate: Number(it.sgstRate) || 0,
          sgstAmount: Number(it.sgstAmount) || 0,
          cgstRate: Number(it.cgstRate) || 0,
          cgstAmount: Number(it.cgstAmount) || 0,
          igstRate: Number(it.igstRate) || 0,
          igstAmount: Number(it.igstAmount) || 0,
          total: Number(it.total) || 0,
        })),
      },
    },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const findPurchaseDebitNotesRepo = async (userId, filters = {}) => {
  const {
    search,
    debitNoteNo,
    party,
    partyName,
    productSku,
    selectedSku,
    lotNo,
    invoiceType,
    startDate,
    endDate,
    page = 1,
    limit = 50,
  } = filters;

  const where = { userId };

  if (debitNoteNo && debitNoteNo.trim()) {
    where.debitNoteNo = { contains: debitNoteNo.trim(), mode: "insensitive" };
  }

  const effectiveParty = (party || partyName || "").trim();
  if (effectiveParty) {
    where.OR = [
      ...(where.OR || []),
      { billingPartyName: { contains: effectiveParty, mode: "insensitive" } },
      { supplier: { partyName: { contains: effectiveParty, mode: "insensitive" } } },
    ];
  }

  if (invoiceType && invoiceType !== "All") {
    where.invoiceType = invoiceType;
  }

  const skuFilter =
    selectedSku && selectedSku !== "All"
      ? selectedSku.trim()
      : productSku && productSku.trim()
        ? productSku.trim()
        : "";

  if (skuFilter) {
    where.items = {
      some: {
        OR: [
          { sku: { contains: skuFilter, mode: "insensitive" } },
          { particular: { contains: skuFilter, mode: "insensitive" } },
        ],
      },
    };
  }

  if (lotNo && lotNo.trim()) {
    where.items = {
      some: {
        ...(where.items?.some || {}),
        lotNo: { contains: lotNo.trim(), mode: "insensitive" },
      },
    };
  }

  if (startDate || endDate) {
    where.debitNoteDate = {};
    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        where.debitNoteDate.gte = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        where.debitNoteDate.lte = e;
      }
    }
  }

  if (search && search.trim()) {
    const q = search.trim();
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { debitNoteNo: { contains: q, mode: "insensitive" } },
          { billingPartyName: { contains: q, mode: "insensitive" } },
          { preparedBy: { contains: q, mode: "insensitive" } },
          { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
        ],
      },
    ];
  }

  const take = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 10000);
  const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * take;

  const [debitNotes, total] = await Promise.all([
    prisma.purchaseDebitNote.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: {
          select: { id: true, partyName: true, phone: true, city: true, state: true, gstin: true },
        },
      },
      orderBy: { debitNoteDate: "desc" },
      skip,
      take,
    }),
    prisma.purchaseDebitNote.count({ where }),
  ]);

  return { debitNotes, total, page: parseInt(page, 10) || 1, limit: take };
};

export const findPurchaseDebitNoteByIdRepo = async (id, userId) => {
  return await prisma.purchaseDebitNote.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const updatePurchaseDebitNoteRepo = async (id, userId, data, items) => {
  const existing = await prisma.purchaseDebitNote.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Purchase Debit Note not found.");
  }

  const totals = computeTotals(data, items);
  const rawSupplierId = data.supplierId || data.partyId;
  const supplierId =
    rawSupplierId !== undefined
      ? rawSupplierId && rawSupplierId !== "temp"
        ? rawSupplierId
        : null
      : existing.supplierId;

  return await prisma.$transaction(async (tx) => {
    await tx.purchaseDebitNoteItem.deleteMany({
      where: { debitNoteId: id },
    });

    return await tx.purchaseDebitNote.update({
      where: { id },
      data: {
        supplierId,
        debitNoteType: data.debitNoteType || existing.debitNoteType,
        invoiceType: data.invoiceType || existing.invoiceType,
        debitNoteNo: data.debitNoteNo || existing.debitNoteNo,
        debitNoteDate: data.debitNoteDate
          ? parseDateOrFallback(data.debitNoteDate, existing.debitNoteDate)
          : existing.debitNoteDate,
        partyGstn: data.partyGstn !== undefined ? data.partyGstn : existing.partyGstn,
        stateCode: data.stateCode !== undefined ? data.stateCode : existing.stateCode,
        billingPartyName: data.billingPartyName || existing.billingPartyName,
        billingAddress: data.billingAddress !== undefined ? data.billingAddress : existing.billingAddress,
        billingCity: data.billingCity !== undefined ? data.billingCity : existing.billingCity,
        billingState: data.billingState !== undefined ? data.billingState : existing.billingState,
        billingPincode: data.billingPincode !== undefined ? data.billingPincode : existing.billingPincode,
        billingMobile: data.billingMobile !== undefined ? data.billingMobile : existing.billingMobile,
        preparedBy: data.preparedBy !== undefined ? data.preparedBy : existing.preparedBy,
        remarks: data.remarks !== undefined ? data.remarks : existing.remarks,
        ...(data.otherExpenses !== undefined
          ? { otherExpenses: Array.isArray(data.otherExpenses) ? data.otherExpenses : [] }
          : {}),
        ...totals,
        items: {
          create: items.map((it, idx) => ({
            itemNo: it.itemNo || idx + 1,
            sku: it.sku,
            particular: it.particular || it.sku,
            refInvoiceNo: it.refInvoiceNo || null,
            size: it.size || null,
            lotNo: it.lotNo || null,
            hsn: it.hsn || null,
            quantity: Number(it.quantity) || 1,
            rate: Number(it.rate) || 0,
            amount: Number(it.amount) || (Number(it.quantity) || 1) * (Number(it.rate) || 0),
            discountPercent: Number(it.discountPercent) || 0,
            discountAmount: Number(it.discountAmount) || 0,
            taxableAmount: Number(it.taxableAmount) || 0,
            sgstRate: Number(it.sgstRate) || 0,
            sgstAmount: Number(it.sgstAmount) || 0,
            cgstRate: Number(it.cgstRate) || 0,
            cgstAmount: Number(it.cgstAmount) || 0,
            igstRate: Number(it.igstRate) || 0,
            igstAmount: Number(it.igstAmount) || 0,
            total: Number(it.total) || 0,
          })),
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });
  });
};

export const deletePurchaseDebitNoteRepo = async (id, userId) => {
  const existing = await prisma.purchaseDebitNote.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Purchase Debit Note not found.");
  }
  await prisma.purchaseDebitNote.delete({ where: { id } });
  return { id };
};
