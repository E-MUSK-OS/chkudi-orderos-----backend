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

export const getNextMaterialPurchaseOrderNoRepo = async (userId) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `PO/${fy}/`;

  const existingOrders = await prisma.materialPurchaseOrder.findMany({
    where: { userId, orderNo: { startsWith: prefix } },
    select: { orderNo: true },
  });

  let maxSeq = 0;
  for (const ord of existingOrders) {
    if (!ord.orderNo) continue;
    const match = ord.orderNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `${prefix}${maxSeq + 1}`;
};

function computeTotals(items = []) {
  const totalOrderedQty = items.reduce((sum, it) => sum + (Number(it.orderedQty) || 0), 0);
  const totalReceivedQty = items.reduce((sum, it) => sum + (Number(it.receivedQty) || 0), 0);
  const totalPendingQty = Math.max(0, totalOrderedQty - totalReceivedQty);
  const totalAmount = items.reduce(
    (sum, it) => sum + (Number(it.orderedQty) || 0) * (Number(it.rate) || 0),
    0
  );
  return { totalOrderedQty, totalReceivedQty, totalPendingQty, totalAmount };
}

function mapItemCreate(it, idx) {
  const oQty = Number(it.orderedQty) || 0;
  const rQty = Number(it.receivedQty) || 0;
  const pQty = it.pendingQty !== undefined ? Number(it.pendingQty) || 0 : Math.max(0, oQty - rQty);
  const rate = Number(it.rate) || 0;
  return {
    itemNo: it.itemNo || idx + 1,
    category: it.category || "Material",
    materialId: it.materialId || null,
    sku: String(it.sku || "").trim(),
    partySku: it.partySku ? String(it.partySku).trim() : null,
    detail: it.detail ? String(it.detail).trim() : null,
    orderedQty: oQty,
    receivedQty: rQty,
    pendingQty: pQty,
    unit: it.unit ? String(it.unit).trim() : "PCS",
    refNo: it.refNo ? String(it.refNo).trim() : null,
    rate,
    amount: Number(it.amount) || oQty * rate,
    rollDetails: Array.isArray(it.rollDetails) ? it.rollDetails : [],
  };
}

export const createMaterialPurchaseOrderRepo = async (userId, data, items = []) => {
  const totals = computeTotals(items);
  const orderDate = parseDateOrFallback(data.orderDate, new Date());
  const expRequiredDate = parseDateOrFallback(data.expRequiredDate, null);

  return await prisma.$transaction(async (tx) => {
    return await tx.materialPurchaseOrder.create({
      data: {
        userId,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || "Direct Supplier",
        contactNo: data.contactNo || null,
        partyGstn: data.partyGstn || null,
        partyAddress: data.partyAddress || null,
        orderNo: data.orderNo,
        orderDate,
        expRequiredDays: Number(data.expRequiredDays) || 0,
        expRequiredDate,
        poDays: Number(data.poDays) || 0,
        preparedBy: data.preparedBy || null,
        status: data.status || "Pending",
        ...totals,
        remarks: data.remarks || null,
        items: {
          create: items.map(mapItemCreate),
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });
  });
};

export const findMaterialPurchaseOrdersRepo = async (userId, filters = {}) => {
  const {
    search,
    party,
    status,
    startDate,
    endDate,
    page = 1,
    limit = 20,
  } = filters;

  const where = { userId };

  if (party && String(party).trim()) {
    where.supplierName = { contains: String(party).trim(), mode: "insensitive" };
  }

  if (status && status !== "All") {
    where.status = status;
  }

  if (startDate || endDate) {
    where.orderDate = {};
    const parsedStart = parseDateOrFallback(startDate);
    const parsedEnd = parseDateOrFallback(endDate);
    if (parsedStart) where.orderDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.orderDate.lte = endOfDay;
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { orderNo: { contains: q, mode: "insensitive" } },
      { supplierName: { contains: q, mode: "insensitive" } },
      { contactNo: { contains: q, mode: "insensitive" } },
      { remarks: { contains: q, mode: "insensitive" } },
      { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(5000, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [orders, total, agg] = await Promise.all([
    prisma.materialPurchaseOrder.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.materialPurchaseOrder.count({ where }),
    prisma.materialPurchaseOrder.aggregate({
      where,
      _sum: {
        totalOrderedQty: true,
        totalReceivedQty: true,
        totalPendingQty: true,
        totalAmount: true,
      },
    }),
  ]);

  return {
    orders,
    total,
    sumOrderedQty: agg._sum.totalOrderedQty || 0,
    sumReceivedQty: agg._sum.totalReceivedQty || 0,
    sumPendingQty: agg._sum.totalPendingQty || 0,
    sumTotalAmount: agg._sum.totalAmount || 0,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMaterialPurchaseOrderByIdRepo = async (id, userId) => {
  return await prisma.materialPurchaseOrder.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const updateMaterialPurchaseOrderRepo = async (id, userId, data, items) => {
  return await prisma.$transaction(async (tx) => {
    const updateData = {
      ...(data.supplierId !== undefined && { supplierId: data.supplierId || null }),
      ...(data.supplierName !== undefined && { supplierName: data.supplierName }),
      ...(data.contactNo !== undefined && { contactNo: data.contactNo || null }),
      ...(data.partyGstn !== undefined && { partyGstn: data.partyGstn || null }),
      ...(data.partyAddress !== undefined && { partyAddress: data.partyAddress || null }),
      ...(data.orderNo !== undefined && { orderNo: data.orderNo }),
      ...(data.orderDate !== undefined && { orderDate: parseDateOrFallback(data.orderDate, new Date()) }),
      ...(data.expRequiredDays !== undefined && { expRequiredDays: Number(data.expRequiredDays) || 0 }),
      ...(data.expRequiredDate !== undefined && { expRequiredDate: parseDateOrFallback(data.expRequiredDate, null) }),
      ...(data.poDays !== undefined && { poDays: Number(data.poDays) || 0 }),
      ...(data.preparedBy !== undefined && { preparedBy: data.preparedBy || null }),
      ...(data.status !== undefined && { status: data.status }),
      ...(data.remarks !== undefined && { remarks: data.remarks || null }),
    };

    if (Array.isArray(items)) {
      const totals = computeTotals(items);
      Object.assign(updateData, totals);
      await tx.materialPurchaseOrderItem.deleteMany({ where: { orderId: id } });
      updateData.items = { create: items.map(mapItemCreate) };
    }

    return await tx.materialPurchaseOrder.update({
      where: { id },
      data: updateData,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });
  });
};

export const deleteMaterialPurchaseOrderRepo = async (id, userId) => {
  return await prisma.materialPurchaseOrder.deleteMany({
    where: { id, userId },
  });
};
