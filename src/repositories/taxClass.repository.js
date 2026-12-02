import prisma from "../config/prisma.js";

const toNum = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

// ============================================================================
// PRODUCT TAX CLASS
// ============================================================================

export async function getNextProductTaxClassCode(userId) {
  const agg = await prisma.productTaxClass.aggregate({
    where: { userId },
    _max: { code: true },
  });
  return (agg._max?.code ?? 0) + 1;
}

export async function listProductTaxClasses(
  userId,
  { search = "", page = 1, limit = 10 } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const skip = (safePage - 1) * safeLimit;
  const trimmed = String(search || "").trim();

  const where = {
    userId,
    isDeleted: false,
    ...(trimmed
      ? {
          OR: [
            { name: { contains: trimmed, mode: "insensitive" } },
            { state: { contains: trimmed, mode: "insensitive" } },
            ...(Number.isInteger(Number(trimmed)) ? [{ code: Number(trimmed) }] : []),
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.productTaxClass.findMany({
      where,
      orderBy: [{ code: "asc" }, { createdAt: "asc" }],
      skip,
      take: safeLimit,
    }),
    prisma.productTaxClass.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

export async function getProductTaxClassById(userId, id) {
  return prisma.productTaxClass.findFirst({
    where: { id, userId, isDeleted: false },
  });
}

export async function createProductTaxClass(userId, data) {
  const trimmedName = String(data.name || "").trim();
  const duplicate = await prisma.productTaxClass.findFirst({
    where: {
      userId,
      isDeleted: false,
      name: { equals: trimmedName, mode: "insensitive" },
    },
  });
  if (duplicate) {
    const err = new Error(`Tax class "${trimmedName}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  const nextCode =
    data.code !== undefined && data.code !== null && data.code !== ""
      ? toNum(data.code, 0)
      : await getNextProductTaxClassCode(userId);

  return prisma.productTaxClass.create({
    data: {
      userId,
      code: nextCode,
      name: trimmedName,
      vat: toNum(data.vat, 0),
      cst: toNum(data.cst, 0),
      cstFormC: toNum(data.cstFormC, 0),
      additionalTax: toNum(data.additionalTax, 0),
      gst: toNum(data.gst, 0),
      state: String(data.state || "Gujarat").trim() || "Gujarat",
    },
  });
}

export async function updateProductTaxClass(userId, id, data) {
  const existing = await getProductTaxClassById(userId, id);
  if (!existing) return null;

  if (data.name !== undefined) {
    const trimmedName = String(data.name).trim();
    const duplicate = await prisma.productTaxClass.findFirst({
      where: {
        userId,
        isDeleted: false,
        id: { not: existing.id },
        name: { equals: trimmedName, mode: "insensitive" },
      },
    });
    if (duplicate) {
      const err = new Error(`Tax class "${trimmedName}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  return prisma.productTaxClass.update({
    where: { id: existing.id },
    data: {
      ...(data.name !== undefined ? { name: String(data.name).trim() } : {}),
      ...(data.vat !== undefined ? { vat: toNum(data.vat, 0) } : {}),
      ...(data.cst !== undefined ? { cst: toNum(data.cst, 0) } : {}),
      ...(data.cstFormC !== undefined ? { cstFormC: toNum(data.cstFormC, 0) } : {}),
      ...(data.additionalTax !== undefined
        ? { additionalTax: toNum(data.additionalTax, 0) }
        : {}),
      ...(data.gst !== undefined ? { gst: toNum(data.gst, 0) } : {}),
      ...(data.state !== undefined
        ? { state: String(data.state || "Gujarat").trim() || "Gujarat" }
        : {}),
    },
  });
}

export async function deleteProductTaxClass(userId, id) {
  const existing = await getProductTaxClassById(userId, id);
  if (!existing) return null;

  return prisma.productTaxClass.update({
    where: { id: existing.id },
    data: { isDeleted: true },
  });
}

// ============================================================================
// SERVICES & TDS
// ============================================================================

export async function getNextServiceTdsCode(userId) {
  const agg = await prisma.serviceTds.aggregate({
    where: { userId },
    _max: { code: true },
  });
  return (agg._max?.code ?? 0) + 1;
}

export async function listServiceTds(
  userId,
  { search = "", page = 1, limit = 10, sortField = "nameOfService", sortDir = "asc" } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const skip = (safePage - 1) * safeLimit;
  const trimmed = String(search || "").trim();

  const where = {
    userId,
    isDeleted: false,
    ...(trimmed
      ? {
          OR: [
            { nameOfService: { contains: trimmed, mode: "insensitive" } },
            { tdsSection: { contains: trimmed, mode: "insensitive" } },
            ...(Number.isInteger(Number(trimmed)) ? [{ code: Number(trimmed) }] : []),
          ],
        }
      : {}),
  };

  const allowedSort = new Set(["nameOfService", "tdsRate", "tdsSection", "code", "createdAt"]);
  const resolvedField = allowedSort.has(sortField) ? sortField : "nameOfService";
  const resolvedDir = sortDir === "desc" ? "desc" : "asc";

  const [items, total] = await Promise.all([
    prisma.serviceTds.findMany({
      where,
      orderBy: [{ [resolvedField]: resolvedDir }, { code: "asc" }],
      skip,
      take: safeLimit,
    }),
    prisma.serviceTds.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

export async function getServiceTdsById(userId, id) {
  return prisma.serviceTds.findFirst({
    where: { id, userId, isDeleted: false },
  });
}

export async function createServiceTds(userId, data) {
  const nextCode =
    data.code !== undefined && data.code !== null && data.code !== ""
      ? toNum(data.code, 0)
      : await getNextServiceTdsCode(userId);

  return prisma.serviceTds.create({
    data: {
      userId,
      code: nextCode,
      nameOfService: String(data.nameOfService || "").trim(),
      tdsRate: toNum(data.tdsRate, 0),
      tdsSection: data.tdsSection ? String(data.tdsSection).trim() : null,
    },
  });
}

export async function updateServiceTds(userId, id, data) {
  const existing = await getServiceTdsById(userId, id);
  if (!existing) return null;

  return prisma.serviceTds.update({
    where: { id: existing.id },
    data: {
      ...(data.nameOfService !== undefined
        ? { nameOfService: String(data.nameOfService).trim() }
        : {}),
      ...(data.tdsRate !== undefined ? { tdsRate: toNum(data.tdsRate, 0) } : {}),
      ...(data.tdsSection !== undefined
        ? { tdsSection: data.tdsSection ? String(data.tdsSection).trim() : null }
        : {}),
    },
  });
}

export async function deleteServiceTds(userId, id) {
  const existing = await getServiceTdsById(userId, id);
  if (!existing) return null;

  return prisma.serviceTds.update({
    where: { id: existing.id },
    data: { isDeleted: true },
  });
}
