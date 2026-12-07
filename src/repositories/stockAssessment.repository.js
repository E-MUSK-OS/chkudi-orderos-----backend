import prisma from "../config/prisma.js";

export const findStockAssessmentsRepo = async (userId, query = {}) => {
  const {
    search = "",
    status = "All",
    date = "",
    startDate = "",
    endDate = "",
    page = 1,
    limit = 10,
  } = query;

  const where = { userId };

  if (status && status !== "All") {
    where.status = status;
  }

  if (startDate || endDate) {
    const range = {};
    if (startDate && String(startDate).trim()) {
      const s = new Date(`${String(startDate).trim()}T00:00:00.000Z`);
      if (!Number.isNaN(s.getTime())) range.gte = s;
    }
    if (endDate && String(endDate).trim()) {
      const e = new Date(`${String(endDate).trim()}T23:59:59.999Z`);
      if (!Number.isNaN(e.getTime())) range.lte = e;
    }
    if (Object.keys(range).length > 0) {
      where.assessmentDate = range;
    }
  } else if (date && String(date).trim()) {
    const start = new Date(`${String(date).trim()}T00:00:00.000Z`);
    const end = new Date(`${String(date).trim()}T23:59:59.999Z`);
    if (!Number.isNaN(start.getTime())) {
      where.assessmentDate = { gte: start, lte: end };
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { sku: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { status: { contains: q, mode: "insensitive" } },
    ];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [items, total] = await Promise.all([
    prisma.stockAssessment.findMany({
      where,
      orderBy: [{ assessmentDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: limitNum,
    }),
    prisma.stockAssessment.count({ where }),
  ]);

  return {
    items,
    total,
    page: pageNum,
    limit: limitNum,
  };
};

export const findStockAssessmentPartiesRepo = async (userId) => {
  return prisma.party.findMany({
    where: { userId },
    select: {
      id: true,
      partyName: true,
      phone: true,
      whatsapp: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      pincode: true,
      gstin: true,
    },
    orderBy: { partyName: "asc" },
  });
};

export const findPartyMaterialsForAssessmentRepo = async (
  userId,
  partyName = "",
  partyId = ""
) => {
  const cleanName = String(partyName || "").trim();
  const cleanId = String(partyId || "").trim();
  if (!cleanName && !cleanId) return [];

  const partyOr = [];
  if (cleanId) partyOr.push({ partyId: cleanId });
  if (cleanName) {
    partyOr.push({ partyName: { equals: cleanName, mode: "insensitive" } });
  }

  const [minItems, mrnItems, refVariants, openingStocks, allVariants] =
    await Promise.all([
      prisma.materialIssueNoteItem.findMany({
        where: { min: { userId, OR: partyOr } },
        select: {
          sku: true,
          unit: true,
          issueQty: true,
          orderQty: true,
          materialId: true,
        },
      }),
      prisma.materialReturnNoteItem.findMany({
        where: { mrn: { userId, OR: partyOr } },
        select: {
          sku: true,
          unit: true,
          returnQty: true,
          materialId: true,
        },
      }),
      cleanName
        ? prisma.materialVariant.findMany({
            where: {
              isActive: true,
              material: {
                userId,
                referenceParty: { equals: cleanName, mode: "insensitive" },
              },
            },
            select: {
              id: true,
              variantSku: true,
              materialId: true,
              material: { select: { unit: true, openingStock: true } },
            },
          })
        : Promise.resolve([]),
      prisma.materialOpeningStock.findMany({
        where: { userId },
        select: { sku: true, openingStock: true },
      }),
      prisma.materialVariant.findMany({
        where: { isActive: true, material: { userId } },
        select: {
          id: true,
          variantSku: true,
          materialId: true,
          material: { select: { unit: true } },
        },
      }),
    ]);

  const openingBySku = new Map(
    openingStocks.map((o) => [
      String(o.sku || "").trim().toLowerCase(),
      Number(o.openingStock) || 0,
    ])
  );
  const variantBySku = new Map(
    allVariants.map((v) => [String(v.variantSku || "").trim().toLowerCase(), v])
  );

  const bySku = new Map();
  const ensureEntry = (sku, fallback = {}) => {
    const key = String(sku || "").trim().toLowerCase();
    if (!key) return null;
    if (!bySku.has(key)) {
      const v = variantBySku.get(key);
      bySku.set(key, {
        variantId: fallback.variantId || v?.id || key,
        materialId: fallback.materialId || v?.materialId || "",
        sku: String(sku).trim(),
        unit: fallback.unit || v?.material?.unit || "KG",
        availableStock: 0,
        realStock: 0,
        remarks: "",
      });
    }
    return bySku.get(key);
  };

  for (const rv of refVariants) {
    const entry = ensureEntry(rv.variantSku, {
      variantId: rv.id,
      materialId: rv.materialId,
      unit: rv.material?.unit || "KG",
    });
    if (!entry) continue;
    const key = String(rv.variantSku || "").trim().toLowerCase();
    const base = openingBySku.has(key)
      ? openingBySku.get(key)
      : Number(rv.material?.openingStock) || 0;
    entry.availableStock += base;
  }

  for (const mi of minItems) {
    const entry = ensureEntry(mi.sku, {
      materialId: mi.materialId,
      unit: mi.unit || "KG",
    });
    if (!entry) continue;
    entry.availableStock += Number(mi.issueQty || mi.orderQty) || 0;
  }

  for (const ri of mrnItems) {
    const entry = ensureEntry(ri.sku, {
      materialId: ri.materialId,
      unit: ri.unit || "KG",
    });
    if (!entry) continue;
    entry.availableStock -= Number(ri.returnQty) || 0;
  }

  return Array.from(bySku.values())
    .map((e) => ({
      ...e,
      availableStock: Math.round(e.availableStock * 100) / 100,
    }))
    .sort((a, b) => a.sku.localeCompare(b.sku));
};

export const createStockAssessmentsRepo = async (userId, payload) => {
  const assessmentDate = payload.assessmentDate
    ? new Date(payload.assessmentDate)
    : new Date();
  const partyId = payload.partyId || null;
  const partyName = String(payload.partyName || "").trim();
  const department = payload.department ? String(payload.department).trim() : null;
  const refNo = payload.refNo ? String(payload.refNo).trim() : null;
  const items = Array.isArray(payload.items) ? payload.items : [];

  return prisma.$transaction(async (tx) => {
    const created = [];
    for (const item of items) {
      const realStock = Number(item.realStock) || 0;
      const availableStock = Number(item.availableStock) || 0;
      const row = await tx.stockAssessment.create({
        data: {
          userId,
          assessmentDate,
          partyId,
          partyName,
          materialId: item.materialId || null,
          variantId: item.variantId || null,
          sku: String(item.sku),
          unit: item.unit || "MTR",
          department,
          refNo,
          availableStock,
          realStock,
          status: "Accepted",
          remarks: item.remarks || null,
        },
      });
      created.push(row);

      const existingOpening = await tx.materialOpeningStock.findFirst({
        where: { userId, sku: String(item.sku) },
        select: { id: true },
      });
      if (existingOpening) {
        await tx.materialOpeningStock.update({
          where: { id: existingOpening.id },
          data: { openingStock: realStock },
        });
      }
    }
    return created;
  });
};

export const updateStockAssessmentRepo = async (id, userId, payload) => {
  const existing = await prisma.stockAssessment.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  const realStock =
    payload.realStock !== undefined
      ? Number(payload.realStock) || 0
      : existing.realStock;
  const remarks =
    payload.remarks !== undefined
      ? String(payload.remarks || "").trim() || null
      : existing.remarks;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.stockAssessment.update({
      where: { id },
      data: { realStock, remarks },
    });

    const existingOpening = await tx.materialOpeningStock.findFirst({
      where: { userId, sku: existing.sku },
      select: { id: true },
    });
    if (existingOpening) {
      await tx.materialOpeningStock.update({
        where: { id: existingOpening.id },
        data: { openingStock: realStock },
      });
    }

    return updated;
  });
};

export const updateStockAssessmentStatusRepo = async (id, userId, status) => {
  const existing = await prisma.stockAssessment.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  return prisma.stockAssessment.update({
    where: { id },
    data: { status },
  });
};

export const deleteStockAssessmentRepo = async (id, userId) => {
  const existing = await prisma.stockAssessment.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;

  await prisma.stockAssessment.delete({ where: { id } });
  return existing;
};
