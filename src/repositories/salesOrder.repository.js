import prisma from "../config/prisma.js";

/**
 * Sales Order repository
 */
function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

function parseDateOrFallback(val, fallback) {
  return parseDateOrNull(val) || fallback;
}

export const getNextSalesOrderNoRepo = async (userId) => {
  const existing = await prisma.salesOrder.findMany({
    where: { userId },
    select: { orderNo: true },
  });

  let maxSeq = 0;
  for (const so of existing) {
    if (!so.orderNo) continue;
    const match = so.orderNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `SO/2026-2027/${maxSeq + 1}`;
};

function computeOrderTotals(data, items) {
  const orderQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  const deliveredQty =
    data.deliveredQty !== undefined
      ? Number(data.deliveredQty) || 0
      : items.reduce((sum, it) => sum + (Number(it.deliveredQty) || 0), 0);
  const pendingQty = Math.max(0, orderQty - deliveredQty);
  const totalAmount =
    Math.round(
      items.reduce(
        (sum, it) =>
          sum + (Number(it.amount) || (Number(it.quantity) || 0) * (Number(it.rate) || 0)),
        0
      ) * 100
    ) / 100;

  return { orderQty, deliveredQty, pendingQty, totalAmount };
}

function mapOrderItems(items) {
  return items.map((it, idx) => {
    const quantity = Number(it.quantity) || 0;
    const deliveredQty = Number(it.deliveredQty) || 0;
    const pendingQty = Math.max(0, quantity - deliveredQty);
    const rate = Number(it.rate) || 0;
    const amount = Math.round(quantity * rate * 100) / 100;
    return {
      itemNo: it.itemNo || idx + 1,
      sku: it.sku,
      particular: it.particular || it.sku,
      size: it.size || null,
      quantity,
      deliveredQty,
      pendingQty,
      rate,
      amount,
    };
  });
}

export const createSalesOrderRepo = async (userId, data, items) => {
  const totals = computeOrderTotals(data, items);
  const rawPartyId = data.partyId || null;
  const partyId = rawPartyId && rawPartyId !== "temp" ? rawPartyId : null;

  return await prisma.salesOrder.create({
    data: {
      userId,
      partyId,
      orderNo: data.orderNo,
      orderDate: parseDateOrFallback(data.orderDate, new Date()),
      salesFor: data.salesFor || "Product",
      poNo: data.poNo || null,
      poDate: parseDateOrNull(data.poDate),
      partyName: data.partyName,
      contactNo: data.contactNo || null,
      partyGstn: data.partyGstn || null,
      stateCode: data.stateCode || null,
      ...totals,
      deliveryStatus: data.deliveryStatus || "Pending",
      fulfillmentPlan: data.fulfillmentPlan || "Completed",
      expRequiredDays: Number(data.expRequiredDays) || 0,
      expDeliveryDate: parseDateOrNull(data.expDeliveryDate),
      soDays: Number(data.soDays) || 0,
      preparedBy: data.preparedBy || "TOPLOT CK",
      remarks: data.remarks || null,
      items: {
        create: mapOrderItems(items),
      },
    },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: true,
    },
  });
};

export const findSalesOrdersRepo = async (userId, filters = {}) => {
  const {
    search,
    party,
    partyName,
    deliveryStatus,
    status,
    fulfillmentPlan,
    ids,
    startDate,
    endDate,
    page = 1,
    limit = 50,
  } = filters;

  const where = { userId };

  if (ids) {
    const idList = Array.isArray(ids)
      ? ids.filter(Boolean)
      : String(ids)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
    if (idList.length > 0) {
      where.id = { in: idList };
    }
  }

  const effectiveParty = (party || partyName || "").trim();
  if (effectiveParty) {
    where.OR = [
      { partyName: { contains: effectiveParty, mode: "insensitive" } },
      { party: { partyName: { contains: effectiveParty, mode: "insensitive" } } },
    ];
  }

  const effectiveStatus = deliveryStatus || status;
  if (effectiveStatus && effectiveStatus !== "All") {
    where.deliveryStatus = effectiveStatus;
  }

  if (fulfillmentPlan && fulfillmentPlan !== "All") {
    where.fulfillmentPlan = fulfillmentPlan;
  }

  if (startDate || endDate) {
    where.orderDate = {};
    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        where.orderDate.gte = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        where.orderDate.lte = e;
      }
    }
  }

  if (search && search.trim()) {
    const q = search.trim();
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { orderNo: { contains: q, mode: "insensitive" } },
          { partyName: { contains: q, mode: "insensitive" } },
          { poNo: { contains: q, mode: "insensitive" } },
          { contactNo: { contains: q, mode: "insensitive" } },
          { preparedBy: { contains: q, mode: "insensitive" } },
          { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
        ],
      },
    ];
  }

  const take = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 10000);
  const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * take;

  const [orders, total] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: {
          select: { id: true, partyName: true, phone: true, city: true, state: true, gstin: true },
        },
      },
      orderBy: { orderDate: "desc" },
      skip,
      take,
    }),
    prisma.salesOrder.count({ where }),
  ]);

  return { orders, total, page: parseInt(page, 10) || 1, limit: take };
};

export const findSalesOrderByIdRepo = async (id, userId) => {
  return await prisma.salesOrder.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: true,
    },
  });
};

export const updateSalesOrderRepo = async (id, userId, data, items) => {
  const existing = await prisma.salesOrder.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Sales Order not found.");
  }

  const totals = computeOrderTotals(data, items);
  const rawPartyId = data.partyId;
  const partyId =
    rawPartyId !== undefined
      ? rawPartyId && rawPartyId !== "temp"
        ? rawPartyId
        : null
      : existing.partyId;

  return await prisma.$transaction(async (tx) => {
    await tx.salesOrderItem.deleteMany({
      where: { salesOrderId: id },
    });

    return await tx.salesOrder.update({
      where: { id },
      data: {
        partyId,
        orderNo: data.orderNo || existing.orderNo,
        orderDate: data.orderDate
          ? parseDateOrFallback(data.orderDate, existing.orderDate)
          : existing.orderDate,
        salesFor: data.salesFor || existing.salesFor,
        poNo: data.poNo !== undefined ? data.poNo : existing.poNo,
        poDate: data.poDate !== undefined ? parseDateOrNull(data.poDate) : existing.poDate,
        partyName: data.partyName || existing.partyName,
        contactNo: data.contactNo !== undefined ? data.contactNo : existing.contactNo,
        partyGstn: data.partyGstn !== undefined ? data.partyGstn : existing.partyGstn,
        stateCode: data.stateCode !== undefined ? data.stateCode : existing.stateCode,
        ...totals,
        deliveryStatus: data.deliveryStatus || existing.deliveryStatus,
        fulfillmentPlan: data.fulfillmentPlan || existing.fulfillmentPlan,
        expRequiredDays:
          data.expRequiredDays !== undefined
            ? Number(data.expRequiredDays) || 0
            : existing.expRequiredDays,
        expDeliveryDate:
          data.expDeliveryDate !== undefined
            ? parseDateOrNull(data.expDeliveryDate)
            : existing.expDeliveryDate,
        soDays: data.soDays !== undefined ? Number(data.soDays) || 0 : existing.soDays,
        preparedBy: data.preparedBy !== undefined ? data.preparedBy : existing.preparedBy,
        remarks: data.remarks !== undefined ? data.remarks : existing.remarks,
        items: {
          create: mapOrderItems(items),
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: true,
      },
    });
  });
};

export const updateSalesOrderFulfillmentRepo = async (id, userId, fulfillmentPlan) => {
  const existing = await prisma.salesOrder.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Sales Order not found.");
  }
  return await prisma.salesOrder.update({
    where: { id },
    data: { fulfillmentPlan: fulfillmentPlan || "Completed" },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: true,
    },
  });
};

export const deleteSalesOrderRepo = async (id, userId) => {
  const existing = await prisma.salesOrder.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Sales Order not found.");
  }
  await prisma.salesOrder.delete({ where: { id } });
  return { id };
};
