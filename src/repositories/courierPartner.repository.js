import prisma from "../config/prisma.js";

/**
 * Resolves the next sequential Courier Partner code for the workspace.
 */
export async function getNextCourierPartnerCode(userId) {
  const agg = await prisma.courierPartner.aggregate({
    where: { userId },
    _max: { code: true },
  });
  return (agg._max?.code ?? 0) + 1;
}

/**
 * Lists non-deleted courier partners for a workspace with optional search & pagination.
 */
export async function listCourierPartners(
  userId,
  { search = "", page = 1, limit = 10 } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const skip = (safePage - 1) * safeLimit;

  const where = {
    userId,
    isDeleted: false,
    ...(search.trim()
      ? {
          OR: [
            { name: { contains: search.trim(), mode: "insensitive" } },
            ...(Number.isInteger(Number(search.trim()))
              ? [{ code: Number(search.trim()) }]
              : []),
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.courierPartner.findMany({
      where,
      orderBy: [{ servicePriority: "asc" }, { code: "asc" }, { createdAt: "asc" }],
      skip,
      take: safeLimit,
    }),
    prisma.courierPartner.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

/**
 * Fetches a single courier partner by ID scoped to the workspace.
 */
export async function getCourierPartnerById(userId, id) {
  return prisma.courierPartner.findFirst({
    where: { id, userId, isDeleted: false },
  });
}

/**
 * Creates a new courier partner with an auto-resolved sequential code if omitted.
 */
export async function createCourierPartner(userId, data) {
  const nextCode =
    data.code !== undefined && data.code !== null && data.code !== ""
      ? Number(data.code)
      : await getNextCourierPartnerCode(userId);

  return prisma.courierPartner.create({
    data: {
      userId,
      code: Number.isFinite(nextCode) ? nextCode : 0,
      name: String(data.name || "").trim(),
      logo: data.logo ? String(data.logo).trim() : null,
      dor: data.dor ? new Date(data.dor) : new Date(),
      freeTrackingNo: 0,
      servicePriority: Number.isFinite(Number(data.servicePriority))
        ? Number(data.servicePriority)
        : 0,
      isTrackingNoRequired: Boolean(data.isTrackingNoRequired),
    },
  });
}

/**
 * Updates an existing courier partner scoped to the workspace.
 */
export async function updateCourierPartner(userId, id, data) {
  const existing = await getCourierPartnerById(userId, id);
  if (!existing) return null;

  return prisma.courierPartner.update({
    where: { id: existing.id },
    data: {
      ...(data.name !== undefined ? { name: String(data.name).trim() } : {}),
      ...(data.logo !== undefined
        ? { logo: data.logo ? String(data.logo).trim() : null }
        : {}),
      ...(data.dor !== undefined ? { dor: new Date(data.dor) } : {}),
      ...(data.servicePriority !== undefined
        ? {
            servicePriority: Number.isFinite(Number(data.servicePriority))
              ? Number(data.servicePriority)
              : 0,
          }
        : {}),
      ...(data.isTrackingNoRequired !== undefined
        ? { isTrackingNoRequired: Boolean(data.isTrackingNoRequired) }
        : {}),
    },
  });
}

/**
 * Soft-deletes a courier partner without removing historical tracking records.
 */
export async function deleteCourierPartner(userId, id) {
  const existing = await getCourierPartnerById(userId, id);
  if (!existing) return null;

  return prisma.courierPartner.update({
    where: { id: existing.id },
    data: { isDeleted: true },
  });
}

/**
 * Bulk-inserts unique tracking numbers for a courier partner and syncs freeTrackingNo count.
 */
export async function uploadCourierTrackingNumbers(
  userId,
  courierPartnerId,
  trackingNumbers
) {
  const partner = await getCourierPartnerById(userId, courierPartnerId);
  if (!partner) return null;

  const uniqueNumbers = Array.from(
    new Set(
      (trackingNumbers || [])
        .map((n) => String(n || "").trim())
        .filter((n) => n.length > 0)
    )
  );

  if (uniqueNumbers.length === 0) {
    return { partner, insertedCount: 0, skippedCount: 0 };
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.courierTrackingNumber.createMany({
      data: uniqueNumbers.map((trackingNo) => ({
        userId,
        courierPartnerId: partner.id,
        trackingNo,
        isUsed: false,
      })),
      skipDuplicates: true,
    });

    const freeCount = await tx.courierTrackingNumber.count({
      where: {
        userId,
        courierPartnerId: partner.id,
        isUsed: false,
      },
    });

    const updatedPartner = await tx.courierPartner.update({
      where: { id: partner.id },
      data: { freeTrackingNo: freeCount },
    });

    return {
      partner: updatedPartner,
      insertedCount: created.count,
      skippedCount: uniqueNumbers.length - created.count,
    };
  });
}

/**
 * Lists tracking numbers belonging to a courier partner.
 */
export async function listCourierTrackingNumbers(
  userId,
  courierPartnerId,
  { status = "all", page = 1, limit = 50 } = {}
) {
  const partner = await getCourierPartnerById(userId, courierPartnerId);
  if (!partner) return null;

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const skip = (safePage - 1) * safeLimit;

  const where = {
    userId,
    courierPartnerId: partner.id,
    ...(status === "free" ? { isUsed: false } : status === "used" ? { isUsed: true } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.courierTrackingNumber.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safeLimit,
    }),
    prisma.courierTrackingNumber.count({ where }),
  ]);

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}
