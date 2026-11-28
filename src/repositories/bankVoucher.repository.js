import prisma from "../config/prisma.js";

/**
 * Builds the Prisma `where` clause for BankVoucher list & aggregation queries.
 */
function buildWhereClause(userId, filters = {}) {
  const {
    search = "",
    bankBook = "",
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

  if (bankBook && bankBook !== "All") {
    where.bankBookName = { contains: bankBook.trim(), mode: "insensitive" };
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
      { bankBookName: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { bankName: { contains: q, mode: "insensitive" } },
      { transactionNo: { contains: q, mode: "insensitive" } },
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
  "bankBookName",
  "partyName",
  "bankName",
  "amount",
  "createdAt",
]);

export const bankVoucherRepository = {
  async findManyPaginated(userId, query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));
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
      prisma.bankVoucher.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      prisma.bankVoucher.count({ where }),
      prisma.bankVoucher.aggregate({
        where: { ...where, entryType: { in: ["Payment", "Advanced Payment"] } },
        _sum: { amount: true },
      }),
      prisma.bankVoucher.aggregate({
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
    return prisma.bankVoucher.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });
  },

  async findById(id, userId) {
    return prisma.bankVoucher.findFirst({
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
    const agg = await prisma.bankVoucher.aggregate({
      where: { userId, entryType, isDeleted: false },
      _max: { voucherNo: true },
    });
    return Number(agg._max.voucherNo || 0) + 1;
  },

  async create(data) {
    return prisma.bankVoucher.create({ data });
  },

  async update(id, userId, data) {
    const existing = await prisma.bankVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.bankVoucher.update({
      where: { id },
      data,
    });
  },

  async softDelete(id, userId) {
    const existing = await prisma.bankVoucher.findFirst({
      where: { id, userId, isDeleted: false },
    });
    if (!existing) return null;
    return prisma.bankVoucher.update({
      where: { id },
      data: { isDeleted: true },
    });
  },

  async bulkCreateInTransaction(records) {
    return prisma.$transaction(async (tx) => {
      const created = [];
      for (const rec of records) {
        const item = await tx.bankVoucher.create({ data: rec });
        created.push(item);
      }
      return created;
    });
  },

  async getBankBookSources(userIds) {
    const ids = Array.isArray(userIds) ? userIds.filter(Boolean) : [userIds];
    const [companies, bankParties] = await Promise.all([
      prisma.company.findMany({
        where: { userId: { in: ids }, status: { not: "INACTIVE" } },
        select: {
          id: true,
          companyName: true,
          bankName: true,
          accountNumber: true,
          accountName: true,
          accountHolderName: true,
          branchName: true,
          ifscCode: true,
        },
      }),
      prisma.party.findMany({
        where: {
          userId: { in: ids },
          isActive: true,
          accountHead: { contains: "bank", mode: "insensitive" },
        },
        select: {
          id: true,
          partyName: true,
          alias: true,
          bankName: true,
          accountNumber: true,
          accountCode: true,
        },
      }),
    ]);

    return { companies, bankParties };
  },
};
