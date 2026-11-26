import prisma from "../config/prisma.js";

/**
 * Sales Credit Note repository
 */
function parseDateOrFallback(val, fallback) {
  if (!val) return fallback;
  const d = new Date(val);
  return isNaN(d.getTime()) ? fallback : d;
}

export const getNextSalesCreditNoteNoRepo = async (userId) => {
  const existing = await prisma.salesCreditNote.findMany({
    where: { userId },
    select: { creditNoteNo: true },
  });

  let maxSeq = 0;
  for (const cn of existing) {
    if (!cn.creditNoteNo) continue;
    const match = cn.creditNoteNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `CN/2026-2027/${maxSeq + 1}`;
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

function mapCreditNoteItems(items) {
  return items.map((it, idx) => ({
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
  }));
}

export const createSalesCreditNoteRepo = async (userId, data, items) => {
  const totals = computeTotals(data, items);
  const rawPartyId = data.partyId || null;
  const partyId = rawPartyId && rawPartyId !== "temp" ? rawPartyId : null;

  return await prisma.salesCreditNote.create({
    data: {
      userId,
      partyId,
      salesFor: data.salesFor || "Product",
      invoiceType: data.invoiceType || "Tax Invoice",
      creditNoteNo: data.creditNoteNo,
      creditNoteDate: parseDateOrFallback(data.creditNoteDate, new Date()),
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
        create: mapCreditNoteItems(items),
      },
    },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: true,
    },
  });
};

export const findSalesCreditNotesRepo = async (userId, filters = {}) => {
  const {
    search,
    creditNoteNo,
    party,
    partyName,
    salesFor,
    invoiceType,
    startDate,
    endDate,
    page = 1,
    limit = 50,
  } = filters;

  const where = { userId };

  if (creditNoteNo && creditNoteNo.trim()) {
    where.creditNoteNo = { contains: creditNoteNo.trim(), mode: "insensitive" };
  }

  const effectiveParty = (party || partyName || "").trim();
  if (effectiveParty) {
    where.OR = [
      ...(where.OR || []),
      { billingPartyName: { contains: effectiveParty, mode: "insensitive" } },
      { party: { partyName: { contains: effectiveParty, mode: "insensitive" } } },
    ];
  }

  if (salesFor && salesFor !== "All") {
    where.salesFor = salesFor;
  }

  if (invoiceType && invoiceType !== "All") {
    where.invoiceType = invoiceType;
  }

  if (startDate || endDate) {
    where.creditNoteDate = {};
    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        where.creditNoteDate.gte = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        where.creditNoteDate.lte = e;
      }
    }
  }

  if (search && search.trim()) {
    const q = search.trim();
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { creditNoteNo: { contains: q, mode: "insensitive" } },
          { billingPartyName: { contains: q, mode: "insensitive" } },
          { preparedBy: { contains: q, mode: "insensitive" } },
          { salesFor: { contains: q, mode: "insensitive" } },
          { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
        ],
      },
    ];
  }

  const take = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 10000);
  const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * take;

  const [creditNotes, total] = await Promise.all([
    prisma.salesCreditNote.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: {
          select: { id: true, partyName: true, phone: true, city: true, state: true, gstin: true },
        },
      },
      orderBy: { creditNoteDate: "desc" },
      skip,
      take,
    }),
    prisma.salesCreditNote.count({ where }),
  ]);

  return { creditNotes, total, page: parseInt(page, 10) || 1, limit: take };
};

export const findSalesCreditNoteByIdRepo = async (id, userId) => {
  return await prisma.salesCreditNote.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: true,
    },
  });
};

export const updateSalesCreditNoteRepo = async (id, userId, data, items) => {
  const existing = await prisma.salesCreditNote.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Sales Credit Note not found.");
  }

  const totals = computeTotals(data, items);
  const rawPartyId = data.partyId;
  const partyId =
    rawPartyId !== undefined
      ? rawPartyId && rawPartyId !== "temp"
        ? rawPartyId
        : null
      : existing.partyId;

  return await prisma.$transaction(async (tx) => {
    await tx.salesCreditNoteItem.deleteMany({
      where: { creditNoteId: id },
    });

    return await tx.salesCreditNote.update({
      where: { id },
      data: {
        partyId,
        salesFor: data.salesFor || existing.salesFor,
        invoiceType: data.invoiceType || existing.invoiceType,
        creditNoteNo: data.creditNoteNo || existing.creditNoteNo,
        creditNoteDate: data.creditNoteDate
          ? parseDateOrFallback(data.creditNoteDate, existing.creditNoteDate)
          : existing.creditNoteDate,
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
          create: mapCreditNoteItems(items),
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: true,
      },
    });
  });
};

export const deleteSalesCreditNoteRepo = async (id, userId) => {
  const existing = await prisma.salesCreditNote.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Sales Credit Note not found.");
  }
  await prisma.salesCreditNote.delete({ where: { id } });
  return { id };
};
