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

export const getNextMaterialPurchaseChallanNoRepo = async (userId) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `PC/${fy}/`;

  const existing = await prisma.materialPurchaseChallan.findMany({
    where: { userId, challanNo: { startsWith: prefix } },
    select: { challanNo: true },
  });

  let maxSeq = 0;
  for (const ch of existing) {
    if (!ch.challanNo) continue;
    const match = ch.challanNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return `${prefix}${maxSeq + 1}`;
};

function computeItemRow(it, idx) {
  const orderedQty = Number(it.orderedQty) || 0;
  const receivedQty = Number(it.receivedQty) || 0;
  const lessPercent = Number(it.lessPercent) || 0;
  const rate = Number(it.rate) || 0;
  const realQty =
    it.realQty !== undefined && it.realQty !== null && Number(it.realQty) > 0
      ? Number(it.realQty)
      : Math.max(0, receivedQty * (1 - lessPercent / 100));
  const amount =
    it.amount !== undefined && it.amount !== null && Number(it.amount) > 0
      ? Number(it.amount)
      : Math.round(realQty * rate * 100) / 100;

  return {
    itemNo: it.itemNo || idx + 1,
    materialId: it.materialId || null,
    partySku: it.partySku ? String(it.partySku).trim() : null,
    sku: String(it.sku || "").trim(),
    poNo: it.poNo ? String(it.poNo).trim() : null,
    orderedQty,
    receivedQty,
    unit: it.unit ? String(it.unit).trim() : "Pcs",
    lessPercent,
    rate,
    amount,
    realQty,
    rollDetails: Array.isArray(it.rollDetails) ? it.rollDetails : [],
  };
}

function computeChallanTotals(items = [], additionalExpense = 0) {
  const mapped = items.map(computeItemRow);
  const totalOrderedQty = mapped.reduce((s, r) => s + r.orderedQty, 0);
  const totalReceivedQty = mapped.reduce((s, r) => s + r.receivedQty, 0);
  const totalRealQty = mapped.reduce((s, r) => s + r.realQty, 0);
  const itemsAmount = mapped.reduce((s, r) => s + r.amount, 0);
  const totalAmount = Math.round((itemsAmount + (Number(additionalExpense) || 0)) * 100) / 100;
  return { mapped, totalOrderedQty, totalReceivedQty, totalRealQty, totalAmount };
}

async function syncLinkedMaterialOrders(tx, userId, poNumbers = []) {
  const uniquePoNos = Array.from(new Set(poNumbers.map((p) => String(p || "").trim()).filter(Boolean)));
  for (const orderNo of uniquePoNos) {
    const order = await tx.materialPurchaseOrder.findFirst({
      where: { userId, orderNo },
      include: { items: true },
    });
    if (!order) continue;

    const challanItems = await tx.materialPurchaseChallanItem.findMany({
      where: {
        poNo: orderNo,
        challan: { userId },
      },
      select: { sku: true, receivedQty: true },
    });

    const receivedBySku = new Map();
    for (const ci of challanItems) {
      const key = String(ci.sku || "").trim().toLowerCase();
      receivedBySku.set(key, (receivedBySku.get(key) || 0) + (Number(ci.receivedQty) || 0));
    }

    let sumOrdered = 0;
    let sumReceived = 0;
    for (const oi of order.items) {
      const key = String(oi.sku || "").trim().toLowerCase();
      const rec = receivedBySku.get(key) || 0;
      const ord = Number(oi.orderedQty) || 0;
      const pend = Math.max(0, ord - rec);
      sumOrdered += ord;
      sumReceived += rec;
      await tx.materialPurchaseOrderItem.update({
        where: { id: oi.id },
        data: { receivedQty: rec, pendingQty: pend },
      });
    }

    const sumPending = Math.max(0, sumOrdered - sumReceived);
    const status =
      sumReceived <= 0 ? "Pending" : sumPending <= 0 ? "Complete" : "Partial";

    await tx.materialPurchaseOrder.update({
      where: { id: order.id },
      data: {
        totalReceivedQty: sumReceived,
        totalPendingQty: sumPending,
        status,
      },
    });
  }
}

export const createMaterialPurchaseChallanRepo = async (userId, data, items = []) => {
  const { mapped, totalOrderedQty, totalReceivedQty, totalRealQty, totalAmount } =
    computeChallanTotals(items, data.additionalExpense);
  const challanDate = parseDateOrFallback(data.challanDate, new Date());

  return await prisma.$transaction(async (tx) => {
    const created = await tx.materialPurchaseChallan.create({
      data: {
        userId,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || "Direct Supplier",
        contactNo: data.contactNo || null,
        challanNo: data.challanNo,
        partyChallanNo: data.partyChallanNo || null,
        challanDate,
        challanFor: data.challanFor || "Purchase",
        courierPartner: data.courierPartner || null,
        lrNo: data.lrNo || null,
        receivedBy: data.receivedBy || null,
        checkedBy: data.checkedBy || null,
        preparedBy: data.preparedBy || null,
        additionalExpense: Number(data.additionalExpense) || 0,
        totalOrderedQty,
        totalReceivedQty,
        totalRealQty,
        totalAmount,
        invoiceStatus: data.invoiceStatus || "Pending",
        remarks: data.remarks || null,
        items: { create: mapped },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });

    await syncLinkedMaterialOrders(
      tx,
      userId,
      mapped.map((m) => m.poNo)
    );

    return created;
  });
};

export const findMaterialPurchaseChallansRepo = async (userId, filters = {}) => {
  const {
    ids,
    search,
    party,
    partyChallanNo,
    challanFor,
    material,
    invoiceStatus,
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
  if (challanFor && challanFor !== "All") {
    where.challanFor = challanFor;
  }
  if (invoiceStatus && invoiceStatus !== "All") {
    where.invoiceStatus = invoiceStatus;
  }
  if (material && material !== "All" && String(material).trim()) {
    where.items = { some: { sku: { contains: String(material).trim(), mode: "insensitive" } } };
  }
  if (startDate || endDate) {
    where.challanDate = {};
    const parsedStart = parseDateOrFallback(startDate);
    const parsedEnd = parseDateOrFallback(endDate);
    if (parsedStart) where.challanDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.challanDate.lte = endOfDay;
    }
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { challanNo: { contains: q, mode: "insensitive" } },
      { partyChallanNo: { contains: q, mode: "insensitive" } },
      { supplierName: { contains: q, mode: "insensitive" } },
      { contactNo: { contains: q, mode: "insensitive" } },
      { preparedBy: { contains: q, mode: "insensitive" } },
      { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(5000, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [challans, total, agg] = await Promise.all([
    prisma.materialPurchaseChallan.findMany({
      where,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
      orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.materialPurchaseChallan.count({ where }),
    prisma.materialPurchaseChallan.aggregate({
      where,
      _sum: {
        totalReceivedQty: true,
        totalRealQty: true,
        totalAmount: true,
      },
    }),
  ]);

  return {
    challans,
    total,
    sumTotalQty: agg._sum.totalReceivedQty || 0,
    sumTotalRealQty: agg._sum.totalRealQty || 0,
    sumTotalAmount: agg._sum.totalAmount || 0,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMaterialPurchaseChallanByIdRepo = async (id, userId) => {
  return await prisma.materialPurchaseChallan.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      supplier: true,
    },
  });
};

export const findSupplierPartySkusRepo = async (userId, supplierId) => {
  if (!supplierId) return [];
  const [challanItems, orderItems] = await Promise.all([
    prisma.materialPurchaseChallanItem.findMany({
      where: {
        challan: { userId, supplierId },
        partySku: { not: null },
      },
      select: {
        partySku: true,
        sku: true,
        materialId: true,
        unit: true,
        rate: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.materialPurchaseOrderItem.findMany({
      where: {
        order: { userId, supplierId },
        partySku: { not: null },
      },
      select: {
        partySku: true,
        sku: true,
        materialId: true,
        category: true,
        unit: true,
        rate: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const map = new Map();
  for (const item of [...challanItems, ...orderItems]) {
    const partySku = item.partySku ? String(item.partySku).trim() : "";
    if (!partySku) continue;
    const key = partySku.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        partySku,
        sku: item.sku || "",
        materialId: item.materialId || null,
        category: item.category || "",
        unit: item.unit || "",
        rate: Number(item.rate) || 0,
      });
    }
  }
  return Array.from(map.values());
};

export const findSupplierPendingMaterialOrdersRepo = async (userId, supplierId) => {
  if (!supplierId) return [];
  const orders = await prisma.materialPurchaseOrder.findMany({
    where: {
      userId,
      supplierId,
      status: { in: ["Pending", "Partial"] },
    },
    include: {
      items: { orderBy: { itemNo: "asc" } },
    },
    orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
  });

  return orders.filter((o) =>
    o.items.some((it) => (Number(it.pendingQty) || 0) > 0)
  );
};

export const updateMaterialPurchaseChallanRepo = async (id, userId, data, items) => {
  return await prisma.$transaction(async (tx) => {
    const existing = await tx.materialPurchaseChallan.findFirst({
      where: { id, userId },
      include: { items: true },
    });
    if (!existing) throw new Error("Material Purchase Challan not found.");

    const oldPoNos = existing.items.map((it) => it.poNo).filter(Boolean);

    const updateData = {
      ...(data.supplierId !== undefined && { supplierId: data.supplierId || null }),
      ...(data.supplierName !== undefined && { supplierName: data.supplierName }),
      ...(data.contactNo !== undefined && { contactNo: data.contactNo || null }),
      ...(data.challanNo !== undefined && { challanNo: data.challanNo }),
      ...(data.partyChallanNo !== undefined && { partyChallanNo: data.partyChallanNo || null }),
      ...(data.challanDate !== undefined && {
        challanDate: parseDateOrFallback(data.challanDate, new Date()),
      }),
      ...(data.challanFor !== undefined && { challanFor: data.challanFor }),
      ...(data.courierPartner !== undefined && { courierPartner: data.courierPartner || null }),
      ...(data.lrNo !== undefined && { lrNo: data.lrNo || null }),
      ...(data.receivedBy !== undefined && { receivedBy: data.receivedBy || null }),
      ...(data.checkedBy !== undefined && { checkedBy: data.checkedBy || null }),
      ...(data.preparedBy !== undefined && { preparedBy: data.preparedBy || null }),
      ...(data.additionalExpense !== undefined && {
        additionalExpense: Number(data.additionalExpense) || 0,
      }),
      ...(data.invoiceStatus !== undefined && { invoiceStatus: data.invoiceStatus }),
      ...(data.remarks !== undefined && { remarks: data.remarks || null }),
    };

    let newPoNos = [];
    if (Array.isArray(items)) {
      const { mapped, totalOrderedQty, totalReceivedQty, totalRealQty, totalAmount } =
        computeChallanTotals(
          items,
          data.additionalExpense !== undefined
            ? data.additionalExpense
            : existing.additionalExpense
        );
      Object.assign(updateData, {
        totalOrderedQty,
        totalReceivedQty,
        totalRealQty,
        totalAmount,
      });
      await tx.materialPurchaseChallanItem.deleteMany({ where: { challanId: id } });
      updateData.items = { create: mapped };
      newPoNos = mapped.map((m) => m.poNo).filter(Boolean);
    }

    const updated = await tx.materialPurchaseChallan.update({
      where: { id },
      data: updateData,
      include: {
        items: { orderBy: { itemNo: "asc" } },
        supplier: true,
      },
    });

    await syncLinkedMaterialOrders(tx, userId, [...oldPoNos, ...newPoNos]);
    return updated;
  });
};

export const deleteMaterialPurchaseChallanRepo = async (id, userId) => {
  return await prisma.$transaction(async (tx) => {
    const existing = await tx.materialPurchaseChallan.findFirst({
      where: { id, userId },
      include: { items: true },
    });
    if (!existing) throw new Error("Material Purchase Challan not found.");
    const poNos = existing.items.map((it) => it.poNo).filter(Boolean);
    await tx.materialPurchaseChallan.delete({ where: { id } });
    await syncLinkedMaterialOrders(tx, userId, poNos);
    return existing;
  });
};
