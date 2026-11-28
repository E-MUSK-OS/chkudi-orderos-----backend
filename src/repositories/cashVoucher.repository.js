import prisma from "../config/prisma.js";

/**
 * Builds the Prisma `where` clause for CashVoucher list & aggregation queries.
 */
function buildWhereClause(userId, filters = {}) {
  const {
    search = "",
    cashBook = "",
    party = "",
    voucherNo = "",
    entryType = "",
    startDate = "",
    endDate = "",
  } = filters;

  const where = {
    userId,
    isDeleted: false,
  };

  if (entryType && entryType !== "All") {
    where.entryType = entryType;
  }

  if (cashBook && cashBook !== "All") {
    where.cashBookName = { contains: cashBook.trim(), mode: "insensitive" };
  }

  if (party && party.trim()) {
    where.partyName = { contains: party.trim(), mode: "insensitive" };
  }

  if (voucherNo && String(voucherNo).trim()) {
    const parsedNo = Number(String(voucherNo).trim());
    if (!Number.isNaN(parsedNo)) {
      where.voucherNo = parsedNo;
    }
  }

  if (startDate || endDate) {
    where.date = {};
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) {
        start.setHours(0, 0, 0, 0);
        where.date.gte = start;
      }
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        where.date.lte = end;
      }
    }
  }

  if (search && search.trim()) {
    const q = search.trim();
    const orConditions = [
      { cashBookName: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { narration: { contains: q, mode: "insensitive" } },
      { accountCode: { contains: q, mode: "insensitive" } },
    ];
    const parsedSearchNo = Number(q);
    if (!Number.isNaN(parsedSearchNo) && Number.isInteger(parsedSearchNo)) {
      orConditions.push({ voucherNo: parsedSearchNo });
    }
    where.OR = orConditions;
  }

  return where;
}

const ALLOWED_SORT_FIELDS = new Set([
  "voucherNo",
  "date",
  "entryType",
  "cashBookName",
  "partyName",
  "amount",
  "createdAt",
]);

export const cashVoucherRepository = {
  async findManyPaginated(userId, query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const sortField = ALLOWED_SORT_FIELDS.has(query.sortField)
      ? query.sortField
      : null;
    const sortAsc = query.sortAsc === "true" || query.sortAsc === true;
    const orderBy = sortField
      ? [{ [sortField]: sortAsc ? "asc" : "desc" }, { createdAt: "desc" }]
      : [{ createdAt: "desc" }];

    const where = buildWhereClause(userId, query);

    const [items, total, paymentAgg, receiptAgg] = await Promise.all([
      prisma.cashVoucher.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      prisma.cashVoucher.count({ where }),
      prisma.cashVoucher.aggregate({
        where: { ...where, entryType: { in: ["Payment", "Advanced Payment"] } },
        _sum: { amount: true },
      }),
      prisma.cashVoucher.aggregate({
        where: { ...where, entryType: { in: ["Receipt", "Advance Receipt"] } },
        _sum: { amount: true },
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPaymentSum: Number(paymentAgg._sum.amount || 0),
      totalReceiptSum: Number(receiptAgg._sum.amount || 0),
    };
  },

  async findAllForExport(userId, query = {}) {
    const where = buildWhereClause(userId, query);
    return prisma.cashVoucher.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
    });
  },

  async findById(id, userId) {
    return prisma.cashVoucher.findFirst({
      where: { id, userId, isDeleted: false },
      include: {
        party: {
          select: {
            id: true,
            partyName: true,
            gstin: true,
            phone: true,
            addressLine1: true,
            addressLine2: true,
            city: true,
            state: true,
            pincode: true,
          },
        },
      },
    });
  },

  async getNextVoucherNo(userId, entryType = "Payment") {
    const agg = await prisma.cashVoucher.aggregate({
      where: { userId, entryType, isDeleted: false },
      _max: { voucherNo: true },
    });
    return Number(agg._max.voucherNo || 0) + 1;
  },

  async create(data) {
    return prisma.cashVoucher.create({ data });
  },

  async update(id, userId, data) {
    const existing = await prisma.cashVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.cashVoucher.update({
      where: { id },
      data,
    });
  },

  async softDelete(id, userId) {
    const existing = await prisma.cashVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.cashVoucher.update({
      where: { id },
      data: { isDeleted: true },
    });
  },

  async getCashBookSources(userIds) {
    const ids = Array.isArray(userIds) ? userIds.filter(Boolean) : [userIds];
    const cashParties = await prisma.party.findMany({
      where: {
        userId: { in: ids },
        isActive: true,
        accountHead: { contains: "cash", mode: "insensitive" },
      },
      select: {
        id: true,
        partyName: true,
        alias: true,
        accountCode: true,
      },
    });
    return { cashParties };
  },
};
