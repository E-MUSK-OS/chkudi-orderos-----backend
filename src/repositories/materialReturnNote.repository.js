import prisma from "../config/prisma.js";

function parseDateOrFallback(val, fallback = null) {
  if (!val) return fallback;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
      const [d, m, y] = trimmed.split("-").map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      if (!isNaN(parsed.getTime())) return parsed;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split("-").map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      if (!isNaN(parsed.getTime())) return parsed;
    }
    const standard = new Date(trimmed);
    if (!isNaN(standard.getTime())) return standard;
  }
  return fallback;
}

function getFinancialYearLabel(date = new Date()) {
  const month = date.getMonth();
  const year = date.getFullYear();
  const startYear = month >= 3 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

export const getNextMrnNoRepo = async (userId) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `MRN/${fy}/`;

  const existing = await prisma.materialReturnNote.findMany({
    where: { userId, mrnNo: { startsWith: prefix } },
    select: { mrnNo: true },
  });

  let maxSeq = 0;
  for (const row of existing) {
    if (!row.mrnNo) continue;
    const match = row.mrnNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return `${prefix}${maxSeq + 1}`;
};

function computeItemRow(it, idx) {
  const issuedQty = Number(it.issuedQty) || 0;
  const takaDetails = Array.isArray(it.takaDetails) ? it.takaDetails : [];
  const basketDetails = Array.isArray(it.basketDetails) ? it.basketDetails : [];
  const basketEnabled = Boolean(it.basketEnabled);

  const takaSum = takaDetails.reduce((s, t) => s + (Number(t.qty) || 0), 0);
  const basketSum = basketEnabled
    ? basketDetails.reduce((s, b) => s + (Number(b.qty) || 0), 0)
    : 0;

  const returnQty =
    it.returnQty !== undefined && it.returnQty !== null && Number(it.returnQty) >= 0
      ? Number(it.returnQty)
      : takaSum + basketSum;
  const rate = Number(it.rate) || 0;
  const amount =
    it.amount !== undefined && it.amount !== null && Number(it.amount) >= 0
      ? Math.round(Number(it.amount) * 100) / 100
      : Math.round(returnQty * rate * 100) / 100;

  return {
    itemNo: it.itemNo || idx + 1,
    materialId: it.materialId || null,
    sku: String(it.sku || "").trim(),
    materialName: it.materialName
      ? String(it.materialName).trim()
      : String(it.sku || "").trim(),
    unit: it.unit ? String(it.unit).trim() : "Kg",
    issuedQty: Math.round(issuedQty * 100) / 100,
    returnQty: Math.round(returnQty * 100) / 100,
    rate,
    amount,
    width: Number(it.width) || 0,
    gsm: Number(it.gsm) || 0,
    takaDetails,
    basketDetails,
    basketEnabled,
  };
}

function computeMrnTotals(items = []) {
  const mapped = items.map(computeItemRow);
  const totalReturnQty =
    Math.round(mapped.reduce((s, r) => s + r.returnQty, 0) * 100) / 100;
  const totalAmount =
    Math.round(mapped.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  return { mapped, totalReturnQty, totalAmount };
}

const partySelect = {
  id: true,
  partyName: true,
  phone: true,
  addressLine1: true,
  city: true,
  state: true,
  gstin: true,
};

export const createMrnRepo = async (userId, data) => {
  const { mapped, totalReturnQty, totalAmount } = computeMrnTotals(data.items || []);

  return prisma.$transaction(async (tx) => {
    const mrnNo = data.mrnNo?.trim() || (await getNextMrnNoRepo(userId));
    const lotDetails = Array.isArray(data.lotDetails) ? data.lotDetails : [];
    return tx.materialReturnNote.create({
      data: {
        userId,
        mrnNo,
        returnDate: parseDateOrFallback(data.returnDate, new Date()),
        department: data.department ? String(data.department).trim() : null,
        lotDetails,
        partyId: data.partyId || null,
        partyName: data.partyName ? String(data.partyName).trim() : null,
        partyMobile: data.partyMobile ? String(data.partyMobile).trim() : null,
        partyAddress: data.partyAddress ? String(data.partyAddress).trim() : null,
        partyGst: data.partyGst ? String(data.partyGst).trim() : null,
        preparedBy: data.preparedBy ? String(data.preparedBy).trim() : null,
        checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
        totalReturnQty,
        totalAmount,
        remarks: data.remarks ? String(data.remarks).trim() : null,
        items: {
          create: mapped,
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: { select: partySelect },
      },
    });
  });
};

export const findMrnsRepo = async (userId, query = {}) => {
  const {
    search = "",
    party = "",
    department = "",
    startDate = "",
    endDate = "",
    page = 1,
    limit = 20,
  } = query;

  const where = { userId };

  if (party && party !== "All") {
    where.partyName = { contains: String(party).trim(), mode: "insensitive" };
  }

  if (department && department !== "All") {
    where.department = { equals: String(department).trim(), mode: "insensitive" };
  }

  const parsedStart = parseDateOrFallback(startDate);
  const parsedEnd = parseDateOrFallback(endDate);
  if (parsedStart || parsedEnd) {
    where.returnDate = {};
    if (parsedStart) where.returnDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.returnDate.lte = endOfDay;
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { mrnNo: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
      { preparedBy: { contains: q, mode: "insensitive" } },
      { checkedBy: { contains: q, mode: "insensitive" } },
      {
        items: {
          some: {
            OR: [
              { sku: { contains: q, mode: "insensitive" } },
              { materialName: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      },
    ];
  }

  const allMatching = await prisma.materialReturnNote.findMany({
    where,
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: { select: partySelect },
    },
    orderBy: [{ returnDate: "desc" }, { createdAt: "desc" }],
  });

  const total = allMatching.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const notes = allMatching.slice(skip, skip + limitNum);
  const sumReturnQty =
    Math.round(
      allMatching.reduce((s, r) => s + (Number(r.totalReturnQty) || 0), 0) * 100
    ) / 100;
  const sumTotalAmount =
    Math.round(
      allMatching.reduce((s, r) => s + (Number(r.totalAmount) || 0), 0) * 100
    ) / 100;

  return {
    notes,
    total,
    sumReturnQty,
    sumTotalAmount,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMrnByIdRepo = async (id, userId) => {
  return prisma.materialReturnNote.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: { select: partySelect },
    },
  });
};

export const updateMrnRepo = async (id, userId, data) => {
  const existing = await prisma.materialReturnNote.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  const { mapped, totalReturnQty, totalAmount } = computeMrnTotals(data.items || []);

  return prisma.$transaction(async (tx) => {
    await tx.materialReturnNoteItem.deleteMany({
      where: { mrnId: id },
    });

    return tx.materialReturnNote.update({
      where: { id },
      data: {
        mrnNo: data.mrnNo ? String(data.mrnNo).trim() : existing.mrnNo,
        returnDate: parseDateOrFallback(data.returnDate, existing.returnDate),
        department:
          data.department !== undefined
            ? data.department
              ? String(data.department).trim()
              : null
            : existing.department,
        lotDetails: Array.isArray(data.lotDetails) ? data.lotDetails : existing.lotDetails,
        partyId: data.partyId !== undefined ? data.partyId || null : existing.partyId,
        partyName:
          data.partyName !== undefined
            ? data.partyName
              ? String(data.partyName).trim()
              : null
            : existing.partyName,
        partyMobile:
          data.partyMobile !== undefined
            ? data.partyMobile
              ? String(data.partyMobile).trim()
              : null
            : existing.partyMobile,
        partyAddress:
          data.partyAddress !== undefined
            ? data.partyAddress
              ? String(data.partyAddress).trim()
              : null
            : existing.partyAddress,
        partyGst:
          data.partyGst !== undefined
            ? data.partyGst
              ? String(data.partyGst).trim()
              : null
            : existing.partyGst,
        preparedBy:
          data.preparedBy !== undefined
            ? data.preparedBy
              ? String(data.preparedBy).trim()
              : null
            : existing.preparedBy,
        checkedBy:
          data.checkedBy !== undefined
            ? data.checkedBy
              ? String(data.checkedBy).trim()
              : null
            : existing.checkedBy,
        totalReturnQty,
        totalAmount,
        remarks:
          data.remarks !== undefined
            ? data.remarks
              ? String(data.remarks).trim()
              : null
            : existing.remarks,
        items: {
          create: mapped,
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: { select: partySelect },
      },
    });
  });
};

export const deleteMrnRepo = async (id, userId) => {
  const existing = await prisma.materialReturnNote.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  await prisma.materialReturnNote.delete({ where: { id } });
  return existing;
};
