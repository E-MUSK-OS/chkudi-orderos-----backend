import prisma from "../config/prisma.js";
import { getMinStaffUsersRepo } from "./materialIssueNote.repository.js";

const DEFAULT_UNITS = ["Pcs", "Roll", "Mtr", "Kg", "Packets", "Box", "Pair", "Set"];

function inferDetailType(_category, unit) {
  const u = String(unit || "").trim().toLowerCase();
  return u === "pc" || u === "pcs" ? "Pcs" : "Taka";
}

export const findOpeningStocksRepo = async (userId, query = {}) => {
  const {
    mode = "pending",
    search = "",
    group = "All",
    page = 1,
    limit = 10,
  } = query;

  const [savedRows, variants, unitOpts, staffUsers] = await Promise.all([
    prisma.materialOpeningStock.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }],
    }),
    prisma.materialVariant.findMany({
      where: { isActive: true, material: { userId } },
      select: {
        id: true,
        variantSku: true,
        materialId: true,
        material: {
          select: {
            id: true,
            category: true,
            unit: true,
            materialCost: true,
          },
        },
      },
      orderBy: { variantSku: "asc" },
    }),
    prisma.dropdownOption.findMany({
      where: { userId, field: "unit", isActive: true },
      select: { label: true },
      orderBy: { label: "asc" },
    }),
    getMinStaffUsersRepo(userId),
  ]);

  const savedBySku = new Map();
  for (const row of savedRows) {
    savedBySku.set(String(row.sku || "").trim().toLowerCase(), row);
  }

  let rows = [];
  if (mode === "completed") {
    rows = savedRows.map((r) => ({
      id: r.id,
      materialId: r.materialId,
      variantId: r.variantId,
      sku: r.sku,
      manufacturingGroup: r.manufacturingGroup || "General",
      detailType: r.detailType || inferDetailType(r.manufacturingGroup, r.unit),
      openingStock: Number(r.openingStock) || 0,
      unit: r.unit || "Pcs",
      rate: Number(r.rate) || 0,
      amount: Number(r.amount) || 0,
      details: Array.isArray(r.details) ? r.details : [],
      checkedBy: r.checkedBy || "",
      hasDetailModal: true,
      isSaved: true,
    }));
  } else {
    rows = variants
      .filter(
        (v) =>
          v.variantSku &&
          !savedBySku.has(String(v.variantSku).trim().toLowerCase())
      )
      .map((v) => {
        const groupName = v.material?.category || "General";
        const unitName = v.material?.unit || "Pcs";
        const rateVal = Number(v.material?.materialCost) || 0;
        return {
          id: v.id,
          materialId: v.materialId,
          variantId: v.id,
          sku: v.variantSku,
          manufacturingGroup: groupName,
          detailType: inferDetailType(groupName, unitName),
          openingStock: 0,
          unit: unitName,
          rate: rateVal,
          amount: 0,
          details: [],
          checkedBy: "",
          hasDetailModal: true,
          isSaved: false,
        };
      });
  }

  const groups = Array.from(
    new Set(rows.map((r) => r.manufacturingGroup).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const unitSet = new Set(DEFAULT_UNITS);
  for (const u of unitOpts) {
    if (u.label) unitSet.add(u.label);
  }
  const units = Array.from(unitSet);

  const q = String(search || "").trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (group && group !== "All" && r.manufacturingGroup !== group) return false;
    if (q) {
      const hay = `${r.sku} ${r.manufacturingGroup} ${r.unit}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  return {
    items: filtered.slice(skip, skip + limitNum),
    total,
    page: pageNum,
    limit: limitNum,
    groups,
    units,
    staffUsers,
  };
};

export const upsertOpeningStockRepo = async (userId, data) => {
  const sku = String(data.sku || "").trim();
  const openingStock = Number(data.openingStock) || 0;
  const rate = Number(data.rate) || 0;
  const amount = Math.round(openingStock * rate * 100) / 100;
  const unit = data.unit ? String(data.unit).trim() : "Pcs";
  const manufacturingGroup = data.manufacturingGroup
    ? String(data.manufacturingGroup).trim()
    : "General";
  const detailType =
    data.detailType || inferDetailType(manufacturingGroup, unit);
  const details = Array.isArray(data.details) ? data.details : [];

  return prisma.materialOpeningStock.upsert({
    where: {
      userId_sku: { userId, sku },
    },
    create: {
      userId,
      materialId: data.materialId || null,
      variantId: data.variantId || null,
      sku,
      manufacturingGroup,
      detailType,
      openingStock,
      unit,
      rate,
      amount,
      details,
      checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
    },
    update: {
      materialId: data.materialId || null,
      variantId: data.variantId || null,
      manufacturingGroup,
      detailType,
      openingStock,
      unit,
      rate,
      amount,
      details,
      checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
    },
  });
};

export const updateOpeningStockByIdRepo = async (id, userId, data) => {
  const existing = await prisma.materialOpeningStock.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  const openingStock =
    data.openingStock !== undefined
      ? Number(data.openingStock) || 0
      : existing.openingStock;
  const rate = data.rate !== undefined ? Number(data.rate) || 0 : existing.rate;
  const amount = Math.round(openingStock * rate * 100) / 100;

  return prisma.materialOpeningStock.update({
    where: { id },
    data: {
      openingStock,
      unit: data.unit !== undefined ? String(data.unit).trim() : existing.unit,
      rate,
      amount,
      details: Array.isArray(data.details) ? data.details : existing.details,
      checkedBy:
        data.checkedBy !== undefined
          ? data.checkedBy
            ? String(data.checkedBy).trim()
            : null
          : existing.checkedBy,
    },
  });
};

export const deleteOpeningStockRepo = async (id, userId) => {
  const existing = await prisma.materialOpeningStock.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  await prisma.materialOpeningStock.delete({ where: { id } });
  return existing;
};
