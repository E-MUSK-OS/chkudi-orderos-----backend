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

export const getNextPurchaseOrderNoRepo = async (userId) => {
  const existingOrders = await prisma.purchaseOrder.findMany({
    where: { userId },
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

  return `PO-${maxSeq + 1}`;
};

export const createPurchaseOrderRepo = async (userId, data, items = []) => {
  const totalOrderedQty = items.reduce((sum, it) => sum + (Number(it.orderedQty || it.quantity) || 0), 0);
  const totalReceivedQty = items.reduce((sum, it) => sum + (Number(it.receivedQty) || 0), 0);
  const totalPendingQty = Math.max(0, totalOrderedQty - totalReceivedQty);
  const totalAmount = items.reduce(
    (sum, it) => sum + (Number(it.orderedQty || it.quantity) || 0) * (Number(it.rate || it.price) || 0),
    0
  );

  const orderDate = parseDateOrFallback(data.orderDate, new Date());
  const deliveryDate = parseDateOrFallback(data.deliveryDate, null);

  return await prisma.$transaction(async (tx) => {
    return await tx.purchaseOrder.create({
      data: {
        userId,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || "Direct Supplier",
        contactNo: data.contactNo || null,
        orderNo: data.orderNo,
        orderDate,
        deliveryDate,
        lotNo: data.lotNo || null,
        status: data.status || "Pending",
        totalOrderedQty,
        totalReceivedQty,
        totalPendingQty,
        totalAmount,
        remarks: data.remarks || null,
        items: {
          create: items.map((it, idx) => {
            const oQty = Number(it.orderedQty || it.quantity) || 0;
            const rQty = Number(it.receivedQty) || 0;
            const pQty = it.pendingQty !== undefined ? Number(it.pendingQty) || 0 : Math.max(0, oQty - rQty);
            const rate = Number(it.rate || it.price) || 0;
            return {
              itemNo: it.itemNo || idx + 1,
              sku: it.sku,
              lotNo: it.lotNo || data.lotNo || null,
              name: it.name || it.sku,
              size: it.size || null,
              orderedQty: oQty,
              receivedQty: rQty,
              pendingQty: pQty,
              rate,
              amount: (Number(it.amount) || oQty * rate),
              remarks: it.remarks || null,
            };
          }),
        },
      },
      include: {
        items: {
          orderBy: { itemNo: "asc" },
        },
        supplier: true,
      },
    });
  });
};

export const findPurchaseOrdersRepo = async (userId, filters = {}) => {
  const {
    search,
    sku,
    lotNo,
    party,
    status,
    startDate,
    endDate,
    page = 1,
    limit = 50,
  } = filters;

  const where = { userId };

  if (status && status !== "All") {
    where.status = { equals: status, mode: "insensitive" };
  }

  if (lotNo && lotNo.trim()) {
    where.OR = [
      ...(where.OR || []),
      { lotNo: { contains: lotNo.trim(), mode: "insensitive" } },
      { items: { some: { lotNo: { contains: lotNo.trim(), mode: "insensitive" } } } },
    ];
  }

  if (sku && sku.trim()) {
    where.items = {
      some: {
        sku: { contains: sku.trim(), mode: "insensitive" },
      },
    };
  }

  if (party && party.trim()) {
    where.supplierName = { contains: party.trim(), mode: "insensitive" };
  }

  if (startDate || endDate) {
    const sDate = parseDateOrFallback(startDate);
    const eDate = parseDateOrFallback(endDate);
    if (sDate || eDate) {
      where.orderDate = {};
      if (sDate) {
        sDate.setHours(0, 0, 0, 0);
        where.orderDate.gte = sDate;
      }
      if (eDate) {
        eDate.setHours(23, 59, 59, 999);
        where.orderDate.lte = eDate;
      }
    }
  }

  if (search && search.trim()) {
    const term = search.trim();
    where.OR = [
      { orderNo: { contains: term, mode: "insensitive" } },
      { supplierName: { contains: term, mode: "insensitive" } },
      { contactNo: { contains: term, mode: "insensitive" } },
      { lotNo: { contains: term, mode: "insensitive" } },
      { items: { some: { sku: { contains: term, mode: "insensitive" } } } },
      { items: { some: { name: { contains: term, mode: "insensitive" } } } },
    ];
  }

  const skip = (Number(page) - 1) * Number(limit);

  const [orders, total, aggregates] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where,
      include: {
        items: {
          orderBy: { itemNo: "asc" },
        },
        supplier: true,
      },
      orderBy: { orderDate: "desc" },
      skip,
      take: Number(limit),
    }),
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.aggregate({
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
    sumOrderedQty: aggregates._sum.totalOrderedQty || 0,
    sumReceivedQty: aggregates._sum.totalReceivedQty || 0,
    sumPendingQty: aggregates._sum.totalPendingQty || 0,
    sumTotalAmount: aggregates._sum.totalAmount || 0,
    page: Number(page),
    limit: Number(limit),
  };
};

export const findPurchaseOrderByIdRepo = async (id, userId) => {
  return await prisma.purchaseOrder.findFirst({
    where: { id, userId },
    include: {
      items: {
        orderBy: { itemNo: "asc" },
      },
      supplier: true,
    },
  });
};

export const updatePurchaseOrderRepo = async (id, userId, data, items) => {
  const existing = await prisma.purchaseOrder.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!existing) return null;

  const totalOrderedQty = items
    ? items.reduce((sum, it) => sum + (Number(it.orderedQty || it.quantity) || 0), 0)
    : existing.totalOrderedQty;
  const totalReceivedQty = items
    ? items.reduce((sum, it) => sum + (Number(it.receivedQty) || 0), 0)
    : existing.totalReceivedQty;
  const totalPendingQty = Math.max(0, totalOrderedQty - totalReceivedQty);
  const totalAmount = items
    ? items.reduce(
        (sum, it) => sum + (Number(it.orderedQty || it.quantity) || 0) * (Number(it.rate || it.price) || 0),
        0
      )
    : existing.totalAmount;

  return await prisma.$transaction(async (tx) => {
    if (items) {
      await tx.purchaseOrderItem.deleteMany({
        where: { orderId: id },
      });
    }

    return await tx.purchaseOrder.update({
      where: { id },
      data: {
        ...(data.orderNo !== undefined ? { orderNo: data.orderNo } : {}),
        ...(data.supplierId !== undefined ? { supplierId: data.supplierId } : {}),
        ...(data.supplierName !== undefined ? { supplierName: data.supplierName } : {}),
        ...(data.contactNo !== undefined ? { contactNo: data.contactNo } : {}),
        ...(data.lotNo !== undefined ? { lotNo: data.lotNo } : {}),
        ...(data.orderDate ? { orderDate: parseDateOrFallback(data.orderDate, existing.orderDate) } : {}),
        ...(data.deliveryDate !== undefined ? { deliveryDate: parseDateOrFallback(data.deliveryDate, null) } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.remarks !== undefined ? { remarks: data.remarks } : {}),
        totalOrderedQty,
        totalReceivedQty,
        totalPendingQty,
        totalAmount,
        ...(items
          ? {
              items: {
                create: items.map((it, idx) => {
                  const oQty = Number(it.orderedQty || it.quantity) || 0;
                  const rQty = Number(it.receivedQty) || 0;
                  const pQty = it.pendingQty !== undefined ? Number(it.pendingQty) || 0 : Math.max(0, oQty - rQty);
                  const rate = Number(it.rate || it.price) || 0;
                  return {
                    itemNo: it.itemNo || idx + 1,
                    sku: it.sku,
                    lotNo: it.lotNo || data.lotNo || existing.lotNo || null,
                    name: it.name || it.sku,
                    size: it.size || null,
                    orderedQty: oQty,
                    receivedQty: rQty,
                    pendingQty: pQty,
                    rate,
                    amount: (Number(it.amount) || oQty * rate),
                    remarks: it.remarks || null,
                  };
                }),
              },
            }
          : {}),
      },
      include: {
        items: {
          orderBy: { itemNo: "asc" },
        },
        supplier: true,
      },
    });
  });
};

export const deletePurchaseOrderRepo = async (id, userId) => {
  const existing = await prisma.purchaseOrder.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  return await prisma.purchaseOrder.delete({
    where: { id },
  });
};
