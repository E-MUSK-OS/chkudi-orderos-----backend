import prisma from "../config/prisma.js";

function buildWhereClause(userId, filters = {}) {
  const { search = "", startDate = "", endDate = "" } = filters;

  const where = {
    userId,
    isDeleted: false,
  };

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
      { creditAccountName: { contains: q, mode: "insensitive" } },
      { debitAccountName: { contains: q, mode: "insensitive" } },
      { narration: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
    ];
    const parsedNo = Number(q);
    if (!Number.isNaN(parsedNo) && Number.isInteger(parsedNo)) {
      orConditions.push({ voucherNo: parsedNo });
    }
    where.OR = orConditions;
  }

  return where;
}

const ALLOWED_SORT_FIELDS = new Set([
  "voucherNo",
  "date",
  "creditAccountName",
  "debitAccountName",
  "narration",
  "refNo",
  "amount",
  "createdAt",
]);

export const journalVoucherRepository = {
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

    const [items, total, amountAgg] = await Promise.all([
      prisma.journalVoucher.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      prisma.journalVoucher.count({ where }),
      prisma.journalVoucher.aggregate({
        where,
        _sum: { amount: true },
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalAmountSum: Number(amountAgg._sum.amount || 0),
    };
  },

  async findAllForExport(userId, query = {}) {
    const where = buildWhereClause(userId, query);
    return prisma.journalVoucher.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
    });
  },

  async findById(id, userId) {
    return prisma.journalVoucher.findFirst({
      where: { id, userId, isDeleted: false },
      include: {
        creditAccount: {
          select: { id: true, partyName: true, gstin: true, phone: true, accountCode: true },
        },
        debitAccount: {
          select: { id: true, partyName: true, gstin: true, phone: true, accountCode: true },
        },
      },
    });
  },

  async getNextVoucherNo(userId) {
    const agg = await prisma.journalVoucher.aggregate({
      where: { userId, isDeleted: false },
      _max: { voucherNo: true },
    });
    return Number(agg._max.voucherNo || 0) + 1;
  },

  async create(data) {
    return prisma.journalVoucher.create({ data });
  },

  async update(id, userId, data) {
    const existing = await prisma.journalVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.journalVoucher.update({
      where: { id },
      data,
    });
  },

  async softDelete(id, userId) {
    const existing = await prisma.journalVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.journalVoucher.update({
      where: { id },
      data: { isDeleted: true },
    });
  },
};
