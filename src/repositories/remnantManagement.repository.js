import prisma from "../config/prisma.js";
import { getMinStaffUsersRepo } from "./materialIssueNote.repository.js";

function generateBasketBarcode(idx = 1) {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const yy = String(now.getFullYear()).slice(-2);
  return `05${mm}${dd}${yy}${String(idx).padStart(5, "0")}`;
}

export const findRemnantInwardsRepo = async (userId, query = {}) => {
  const { search = "", source = "All", page = 1, limit = 10 } = query;

  const where = { userId };
  if (source && source !== "All") {
    where.source = source;
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { sku: { contains: q, mode: "insensitive" } },
      { source: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { basket: { basketName: { contains: q, mode: "insensitive" } } },
      { basket: { basketGroup: { contains: q, mode: "insensitive" } } },
    ];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [rows, total, distinctSources] = await Promise.all([
    prisma.remnantInwardItem.findMany({
      where,
      include: {
        basket: {
          select: {
            id: true,
            basketName: true,
            basketGroup: true,
            rackNo: true,
            barcode: true,
          },
        },
      },
      orderBy: [{ createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.remnantInwardItem.count({ where }),
    prisma.remnantInwardItem.findMany({
      where: { userId },
      select: { source: true },
      distinct: ["source"],
    }),
  ]);

  const items = rows.map((r) => ({
    id: r.id,
    basketId: r.basketId,
    materialId: r.materialId || "",
    sku: r.sku,
    unit: r.unit || "MTR",
    basketName: r.basket?.basketName || "-",
    basketGroup: r.basket?.basketGroup || "Basket-001",
    rackNo: r.basket?.rackNo || "R-01",
    barcode: r.basket?.barcode || "",
    source: r.source,
    refNo: r.refNo || "-",
    qty: Number(r.qty) || 0,
    createdAt: r.createdAt,
  }));

  const sourceSet = new Set([
    "Direct",
    "MRN",
    "MIN",
    "CPR",
    "CPRL",
    "STN",
    "RSTN",
    "Sales",
    "IHJWLR",
    "IHJWR",
  ]);
  for (const s of distinctSources) {
    if (s.source) sourceSet.add(s.source);
  }

  return {
    items,
    total,
    page: pageNum,
    limit: limitNum,
    sources: Array.from(sourceSet),
  };
};

export const findRemnantBasketsRepo = async (userId, query = {}) => {
  const { barcode = "" } = query;

  // Sync any configured basket dropdown options into RemnantBasket safely
  const [dropdownBaskets, existingBaskets, variants, rackRows, staffUsers] =
    await Promise.all([
      prisma.dropdownOption.findMany({
        where: { userId, field: "baskets", isActive: true },
        select: { label: true },
        orderBy: { label: "asc" },
      }),
      prisma.remnantBasket.findMany({
        where: { userId },
        select: { basketName: true },
      }),
      prisma.materialVariant.findMany({
        where: { isActive: true, material: { userId } },
        select: {
          id: true,
          variantSku: true,
          materialId: true,
          material: { select: { unit: true } },
        },
        orderBy: { variantSku: "asc" },
      }),
      prisma.rackStructure.findMany({
        where: { userId, isDeleted: false },
        select: { rackAddress: true },
        orderBy: { rackAddress: "asc" },
      }),
      getMinStaffUsersRepo(userId),
    ]);

  const existingNames = new Set(
    existingBaskets.map((b) => String(b.basketName).trim().toLowerCase())
  );
  const toCreate = [];
  let seq = existingBaskets.length + 1;
  for (const opt of dropdownBaskets) {
    const label = String(opt.label || "").trim();
    if (label && !existingNames.has(label.toLowerCase())) {
      existingNames.add(label.toLowerCase());
      toCreate.push({
        userId,
        basketName: label,
        basketGroup: "Basket-001",
        rackNo: "R-01",
        barcode: generateBasketBarcode(seq++),
        isFull: false,
      });
    }
  }
  if (toCreate.length > 0) {
    await prisma.remnantBasket.createMany({
      data: toCreate,
      skipDuplicates: true,
    });
  }

  const basketWhere = { userId };
  if (barcode && String(barcode).trim()) {
    const bq = String(barcode).trim();
    basketWhere.OR = [
      { barcode: { contains: bq, mode: "insensitive" } },
      { basketName: { contains: bq, mode: "insensitive" } },
      { basketGroup: { contains: bq, mode: "insensitive" } },
    ];
  }

  const allBaskets = await prisma.remnantBasket.findMany({
    where: basketWhere,
    include: {
      inwardItems: {
        orderBy: [{ createdAt: "desc" }],
      },
    },
    orderBy: [{ basketName: "asc" }],
  });

  const baskets = allBaskets.map((b) => {
    const items = (b.inwardItems || []).map((it) => ({
      id: it.id,
      sku: it.sku,
      unit: it.unit || "MTR",
      source: it.source,
      refNo: it.refNo || "-",
      qty: Number(it.qty) || 0,
    }));
    const totalQty =
      Math.round(items.reduce((sum, it) => sum + it.qty, 0) * 100) / 100;
    const unit = items[0]?.unit || "MTR";
    return {
      id: b.id,
      basketName: b.basketName,
      basketGroup: b.basketGroup,
      rackNo: b.rackNo || "R-01",
      barcode: b.barcode,
      isFull: b.isFull,
      items,
      totalQty,
      unit,
    };
  });

  const emptyBaskets = baskets.filter((b) => b.totalQty <= 0);
  const rackSet = new Set(["R-01", "R-02", "R-03"]);
  for (const r of rackRows) {
    if (r.rackAddress) rackSet.add(r.rackAddress);
  }
  for (const b of allBaskets) {
    if (b.rackNo) rackSet.add(b.rackNo);
  }

  return {
    baskets,
    emptyBaskets,
    racks: Array.from(rackSet).sort((a, b) => a.localeCompare(b)),
    staffUsers,
    materials: variants
      .filter((v) => v.variantSku)
      .map((v) => ({
        id: v.id,
        materialId: v.materialId,
        sku: v.variantSku,
        unit: v.material?.unit || "MTR",
      })),
  };
};

export const createRemnantBasketRepo = async (userId, payload) => {
  const count = await prisma.remnantBasket.count({ where: { userId } });
  return prisma.remnantBasket.create({
    data: {
      userId,
      basketName: String(payload.basketName).trim(),
      basketGroup: String(payload.basketGroup || "Basket-001").trim(),
      rackNo: String(payload.rackNo || "R-01").trim(),
      barcode: String(payload.barcode || generateBasketBarcode(count + 1)).trim(),
      isFull: false,
    },
  });
};

export const toggleRemnantBasketFullRepo = async (id, userId, isFull) => {
  const existing = await prisma.remnantBasket.findFirst({
    where: { id, userId },
    select: { id: true, isFull: true },
  });
  if (!existing) return null;

  return prisma.remnantBasket.update({
    where: { id },
    data: { isFull: typeof isFull === "boolean" ? isFull : !existing.isFull },
  });
};

export const createRemnantInwardRepo = async (userId, payload) => {
  const basket = await prisma.remnantBasket.findFirst({
    where: { id: payload.basketId, userId },
    select: { id: true },
  });
  if (!basket) return null;

  const entries =
    Array.isArray(payload.entries) && payload.entries.length > 0
      ? payload.entries
      : [{ qty: payload.qty, pcs: 1 }];

  return prisma.$transaction(async (tx) => {
    if (payload.rackNo) {
      await tx.remnantBasket.update({
        where: { id: basket.id },
        data: { rackNo: String(payload.rackNo).trim() },
      });
    }

    const created = [];
    for (const entry of entries) {
      const q = Number(entry.qty) || 0;
      const pcs = Math.max(1, Number(entry.pcs) || 1);
      if (q <= 0) continue;
      const row = await tx.remnantInwardItem.create({
        data: {
          userId,
          basketId: basket.id,
          materialId: payload.materialId || null,
          sku: String(payload.sku).trim(),
          unit: payload.unit || "MTR",
          source: payload.source || "Direct",
          refNo: payload.refNo ? String(payload.refNo).trim() : null,
          qty: Math.round(q * pcs * 100) / 100,
        },
      });
      created.push(row);
    }
    return created[0] || null;
  });
};

export const updateRemnantInwardQtyRepo = async (id, userId, qty) => {
  const existing = await prisma.remnantInwardItem.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  return prisma.remnantInwardItem.update({
    where: { id },
    data: { qty: Number(qty) || 0 },
  });
};

export const deleteRemnantInwardRepo = async (id, userId) => {
  const existing = await prisma.remnantInwardItem.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  await prisma.remnantInwardItem.delete({ where: { id } });
  return existing;
};

/* =========================================================
 * Outward (Basket)
 * ======================================================= */
export const findRemnantOutwardsRepo = async (userId, query = {}) => {
  const { search = "", source = "All", page = 1, limit = 10 } = query;

  const where = { userId };
  if (source && source !== "All") {
    where.source = source;
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { sku: { contains: q, mode: "insensitive" } },
      { source: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { basket: { basketName: { contains: q, mode: "insensitive" } } },
      { basket: { basketGroup: { contains: q, mode: "insensitive" } } },
    ];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [rows, total, distinctSources] = await Promise.all([
    prisma.remnantOutwardItem.findMany({
      where,
      include: {
        basket: {
          select: {
            id: true,
            basketName: true,
            basketGroup: true,
            rackNo: true,
            barcode: true,
          },
        },
      },
      orderBy: [{ createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.remnantOutwardItem.count({ where }),
    prisma.remnantOutwardItem.findMany({
      where: { userId },
      select: { source: true },
      distinct: ["source"],
    }),
  ]);

  const items = rows.map((r) => ({
    id: r.id,
    basketId: r.basketId,
    materialId: r.materialId || "",
    sku: r.sku,
    unit: r.unit || "MTR",
    basketName: r.basket?.basketName || "-",
    basketGroup: r.basket?.basketGroup || "Basket-001",
    rackNo: r.basket?.rackNo || "R-01",
    barcode: r.basket?.barcode || "",
    source: r.source,
    refNo: r.refNo || "-",
    qty: Number(r.qty) || 0,
    checkedBy: r.checkedBy || "",
    createdAt: r.createdAt,
  }));

  const sourceSet = new Set([
    "Direct",
    "MRN",
    "MIN",
    "CPR",
    "CPRL",
    "STN",
    "RSTN",
    "Sales",
    "IHJWLR",
    "IHJWR",
  ]);
  for (const s of distinctSources) {
    if (s.source) sourceSet.add(s.source);
  }

  return {
    items,
    total,
    page: pageNum,
    limit: limitNum,
    sources: Array.from(sourceSet),
  };
};

export const createRemnantOutwardRepo = async (userId, payload) => {
  const basket = await prisma.remnantBasket.findFirst({
    where: { id: payload.basketId, userId },
    select: { id: true },
  });
  if (!basket) return null;

  const entries = Array.isArray(payload.entries) ? payload.entries : [];

  return prisma.$transaction(async (tx) => {
    if (payload.rackNo) {
      await tx.remnantBasket.update({
        where: { id: basket.id },
        data: { rackNo: String(payload.rackNo).trim() },
      });
    }

    const created = [];
    for (const entry of entries) {
      const outQty = Math.round((Number(entry.qty) || 0) * 100) / 100;
      if (outQty <= 0) continue;

      const inward = await tx.remnantInwardItem.findFirst({
        where: { id: entry.inwardItemId, basketId: basket.id, userId },
      });
      if (!inward) continue;

      const available = Number(inward.qty) || 0;
      const actualOut = Math.min(outQty, available);
      if (actualOut <= 0) continue;

      const outRow = await tx.remnantOutwardItem.create({
        data: {
          userId,
          basketId: basket.id,
          inwardItemId: inward.id,
          materialId: inward.materialId || null,
          sku: inward.sku,
          unit: inward.unit || "MTR",
          source: payload.source || "Direct",
          refNo: payload.refNo ? String(payload.refNo).trim() : inward.refNo || null,
          qty: actualOut,
          checkedBy: payload.checkedBy ? String(payload.checkedBy).trim() : null,
        },
      });
      created.push(outRow);

      const remaining = Math.round((available - actualOut) * 100) / 100;
      if (remaining <= 0) {
        await tx.remnantInwardItem.delete({ where: { id: inward.id } });
      } else {
        await tx.remnantInwardItem.update({
          where: { id: inward.id },
          data: { qty: remaining },
        });
      }
    }

    const remainingCount = await tx.remnantInwardItem.count({
      where: { basketId: basket.id, userId },
    });
    if (remainingCount === 0) {
      await tx.remnantBasket.update({
        where: { id: basket.id },
        data: { isFull: false },
      });
    }

    return created;
  });
};

export const updateRemnantOutwardQtyRepo = async (id, userId, qty) => {
  const existing = await prisma.remnantOutwardItem.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  return prisma.remnantOutwardItem.update({
    where: { id },
    data: { qty: Number(qty) || 0 },
  });
};

export const deleteRemnantOutwardRepo = async (id, userId) => {
  const existing = await prisma.remnantOutwardItem.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  await prisma.remnantOutwardItem.delete({ where: { id } });
  return existing;
};
