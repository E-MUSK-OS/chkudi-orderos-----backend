import prisma from "../config/prisma.js";

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const getOrderDeskSummaryRepo = async (
  userId,
  { category = "Fabric", search = "" } = {}
) => {
  const normalizedCategory =
    String(category).trim().toLowerCase() === "trim" ? "Trim" : "Fabric";

  const [selectedLots, materials, challanItems, returnDnItems, poItems] =
    await Promise.all([
      prisma.materialOrderDeskLot.findMany({
        where: { userId, isSelected: true },
        include: {
          requirements: {
            where: { category: normalizedCategory },
          },
        },
      }),
      prisma.material.findMany({
        where: { userId, isActive: true },
        select: {
          id: true,
          sku: true,
          masterSku: true,
          materialName: true,
          category: true,
          unit: true,
          openingStock: true,
        },
      }),
      prisma.materialPurchaseChallanItem.findMany({
        where: { challan: { userId } },
        select: { sku: true, receivedQty: true },
      }),
      prisma.materialPurchaseDebitNoteItem.findMany({
        where: { debitNote: { userId, debitNoteType: "Return" } },
        select: { sku: true, qty: true },
      }),
      prisma.materialPurchaseOrderItem.findMany({
        where: { order: { userId }, pendingQty: { gt: 0 } },
        select: { sku: true, pendingQty: true },
      }),
    ]);

  // Build stock & PO maps keyed by lowercase SKU
  const materialBySku = new Map();
  const stockBySku = new Map();
  for (const m of materials) {
    const keys = [m.sku, m.masterSku, m.materialName]
      .filter(Boolean)
      .map((k) => String(k).trim().toLowerCase());
    const opening = Number(m.openingStock) || 0;
    for (const k of keys) {
      if (!materialBySku.has(k)) materialBySku.set(k, m);
      if (!stockBySku.has(k)) stockBySku.set(k, opening);
    }
  }

  for (const ci of challanItems) {
    const k = String(ci.sku || "").trim().toLowerCase();
    if (!k) continue;
    stockBySku.set(k, (stockBySku.get(k) || 0) + (Number(ci.receivedQty) || 0));
  }

  for (const ri of returnDnItems) {
    const k = String(ri.sku || "").trim().toLowerCase();
    if (!k) continue;
    stockBySku.set(k, Math.max(0, (stockBySku.get(k) || 0) - (Number(ri.qty) || 0)));
  }

  const poQtyBySku = new Map();
  for (const pi of poItems) {
    const k = String(pi.sku || "").trim().toLowerCase();
    if (!k) continue;
    poQtyBySku.set(k, (poQtyBySku.get(k) || 0) + (Number(pi.pendingQty) || 0));
  }

  // Aggregate requirements from selected lots
  const aggMap = new Map();
  for (const lot of selectedLots) {
    for (const req of lot.requirements || []) {
      const displaySku = String(req.sku || "").trim();
      if (!displaySku) continue;
      const key = displaySku.toLowerCase();
      const mat = materialBySku.get(key);
      const existing = aggMap.get(key) || {
        sku: displaySku,
        materialId: req.materialId || mat?.id || null,
        category: normalizedCategory,
        unit: req.unit || mat?.unit || "MTR",
        requiredQty: 0,
        issueQty: 0,
        stock: round2(stockBySku.get(key) || 0),
        poQty: round2(poQtyBySku.get(key) || 0),
        shortSurplus: 0,
      };
      existing.requiredQty = round2(existing.requiredQty + (Number(req.requiredQty) || 0));
      existing.issueQty = round2(existing.issueQty + (Number(req.issueQty) || 0));
      aggMap.set(key, existing);
    }
  }

  const searchQ = String(search || "").trim().toLowerCase();
  const rows = [];
  for (const item of aggMap.values()) {
    if (searchQ && !item.sku.toLowerCase().includes(searchQ)) continue;
    item.shortSurplus = round2(item.stock + item.poQty + item.issueQty - item.requiredQty);
    rows.push(item);
  }

  rows.sort((a, b) => a.sku.localeCompare(b.sku));

  const totals = rows.reduce(
    (acc, r) => ({
      sumRequiredQty: round2(acc.sumRequiredQty + r.requiredQty),
      sumIssueQty: round2(acc.sumIssueQty + r.issueQty),
      sumStock: round2(acc.sumStock + r.stock),
      sumPoQty: round2(acc.sumPoQty + r.poQty),
      sumShortSurplus: round2(acc.sumShortSurplus + r.shortSurplus),
    }),
    {
      sumRequiredQty: 0,
      sumIssueQty: 0,
      sumStock: 0,
      sumPoQty: 0,
      sumShortSurplus: 0,
    }
  );

  return {
    category: normalizedCategory,
    selectedLotCount: selectedLots.length,
    rows,
    ...totals,
  };
};

export const getOrderDeskLotsRepo = async (
  userId,
  { masterSku = "", productSku = "" } = {}
) => {
  const where = { userId };
  if (masterSku && masterSku !== "All") {
    where.masterSku = { contains: String(masterSku).trim(), mode: "insensitive" };
  }
  if (productSku && productSku !== "All") {
    where.productSku = { contains: String(productSku).trim(), mode: "insensitive" };
  }

  const [lots, allLots, products, variants] = await Promise.all([
    prisma.materialOrderDeskLot.findMany({
      where,
      include: { requirements: true },
      orderBy: [{ createdAt: "desc" }, { lotNo: "desc" }],
    }),
    prisma.materialOrderDeskLot.findMany({
      where: { userId },
      select: { masterSku: true, productSku: true },
    }),
    prisma.product.findMany({
      where: { userId, isActive: true },
      select: { masterSku: true },
    }),
    prisma.productVariant.findMany({
      where: { product: { userId, isActive: true } },
      select: { variantSku: true },
    }),
  ]);

  const masterSkus = Array.from(
    new Set(
      [
        ...allLots.map((l) => l.masterSku),
        ...products.map((p) => p.masterSku),
      ].filter(Boolean)
    )
  ).sort();
  const productSkus = Array.from(
    new Set(
      [
        ...allLots.map((l) => l.productSku),
        ...variants.map((v) => v.variantSku),
      ].filter(Boolean)
    )
  ).sort();

  return {
    lots,
    masterSkus,
    productSkus,
  };
};

export const createOrderDeskLotRepo = async (userId, data) => {
  let lotNo = data.lotNo ? String(data.lotNo).trim() : "";
  if (!lotNo) {
    const existing = await prisma.materialOrderDeskLot.findMany({
      where: { userId, lotNo: { startsWith: "LT" } },
      select: { lotNo: true },
    });
    let maxNum = 0;
    for (const row of existing) {
      const n = parseInt(row.lotNo.slice(2), 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
    lotNo = `LT${String(maxNum + 1).padStart(5, "0")}`;
  }

  const requirements = Array.isArray(data.requirements)
    ? data.requirements
        .map((r) => ({
          materialId: r.materialId ? String(r.materialId) : null,
          sku: String(r.sku || "").trim(),
          category:
            String(r.category || "").trim().toLowerCase() === "trim" ? "Trim" : "Fabric",
          unit: r.unit ? String(r.unit).trim() : "MTR",
          requiredQty: Number(r.requiredQty) || 0,
          issueQty: Number(r.issueQty) || 0,
        }))
        .filter((r) => r.sku)
    : [];

  return await prisma.materialOrderDeskLot.create({
    data: {
      userId,
      lotNo,
      masterSku: String(data.masterSku || "").trim(),
      productSku: String(data.productSku || "").trim(),
      quantity: Number(data.quantity) || 0,
      status: data.status ? String(data.status).trim() : "Pending",
      isSelected: data.isSelected !== undefined ? Boolean(data.isSelected) : true,
      requirements: {
        create: requirements,
      },
    },
    include: { requirements: true },
  });
};

export const updateOrderDeskLotSelectionRepo = async (
  userId,
  { lotIds, isSelected, all = false }
) => {
  if (all) {
    await prisma.materialOrderDeskLot.updateMany({
      where: { userId },
      data: { isSelected: Boolean(isSelected) },
    });
  } else if (Array.isArray(lotIds) && lotIds.length > 0) {
    await prisma.materialOrderDeskLot.updateMany({
      where: { userId, id: { in: lotIds } },
      data: { isSelected: Boolean(isSelected) },
    });
  }
  return { updated: true };
};

export const deleteOrderDeskLotRepo = async (id, userId) => {
  const existing = await prisma.materialOrderDeskLot.findFirst({
    where: { id, userId },
  });
  if (!existing) throw new Error("Order Desk Lot not found.");
  await prisma.materialOrderDeskLot.delete({ where: { id } });
  return { id };
};
