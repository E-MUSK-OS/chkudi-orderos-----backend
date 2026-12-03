import prisma from "../config/prisma.js";

const DEFAULT_DEPARTMENTS = [
  "Admin",
  "Cutting",
  "Stitching",
  "Finishing",
  "Store",
  "Inventory",
  "Accounts",
  "Marketing & Sales",
  "Maintenance",
  "HR",
  "Computer Operator",
  "Production [Overall]",
  "Production [Sub-Stitching]",
  "Sales & Dispatched",
];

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

export const getNextMinNoRepo = async (userId) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `MIN/${fy}/`;

  const existing = await prisma.materialIssueNote.findMany({
    where: { userId, minNo: { startsWith: prefix } },
    select: { minNo: true },
  });

  let maxSeq = 0;
  for (const row of existing) {
    if (!row.minNo) continue;
    const match = row.minNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return `${prefix}${maxSeq + 1}`;
};

function computeItemRow(it, idx) {
  const realStock = Number(it.realStock) || 0;
  const availableStock = Number(it.availableStock) || 0;
  const partyAvailableStock = Number(it.partyAvailableStock) || 0;
  const orderQty = Number(it.orderQty) || 0;
  const takaDetails = Array.isArray(it.takaDetails) ? it.takaDetails : [];
  const takaSum = takaDetails.reduce((s, t) => s + (Number(t.qty) || 0), 0);
  const issueQty =
    it.issueQty !== undefined && it.issueQty !== null && Number(it.issueQty) > 0
      ? Number(it.issueQty)
      : takaSum;
  const rate = Number(it.rate) || 0;
  const amount =
    it.amount !== undefined && it.amount !== null && Number(it.amount) > 0
      ? Number(it.amount)
      : Math.round(issueQty * rate * 100) / 100;

  return {
    itemNo: it.itemNo || idx + 1,
    materialId: it.materialId || null,
    sku: String(it.sku || "").trim(),
    materialName: it.materialName ? String(it.materialName).trim() : String(it.sku || "").trim(),
    unit: it.unit ? String(it.unit).trim() : "Kg",
    realStock,
    availableStock,
    partyAvailableStock,
    orderQty,
    issueQty: Math.round(issueQty * 100) / 100,
    rate,
    amount,
    takaDetails,
    assessment: it.assessment && typeof it.assessment === "object" ? it.assessment : {},
  };
}

function computeMinTotals(items = []) {
  const mapped = items.map(computeItemRow);
  const totalIssueQty = Math.round(mapped.reduce((s, r) => s + r.issueQty, 0) * 100) / 100;
  const totalAmount = Math.round(mapped.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  return { mapped, totalIssueQty, totalAmount };
}

export const createMinRepo = async (userId, data) => {
  const { mapped, totalIssueQty, totalAmount } = computeMinTotals(data.items || []);

  return prisma.$transaction(async (tx) => {
    const minNo = data.minNo?.trim() || (await getNextMinNoRepo(userId));
    const lotDetails =
      Array.isArray(data.lotDetails) && data.lotDetails.length > 0
        ? data.lotDetails
        : [{ lotNo: `LT${String(Math.floor(1000 + Math.random() * 90000)).padStart(5, "0")}` }];
    return tx.materialIssueNote.create({
      data: {
        userId,
        minNo,
        issueDate: parseDateOrFallback(data.issueDate, new Date()),
        department: data.department ? String(data.department).trim() : null,
        lotDetails,
        refNo: data.refNo ? String(data.refNo).trim() : null,
        refMaster: data.refMaster ? String(data.refMaster).trim() : null,
        mioNo: data.mioNo ? String(data.mioNo).trim() : null,
        partyId: data.partyId || null,
        partyName: data.partyName ? String(data.partyName).trim() : null,
        partyMobile: data.partyMobile ? String(data.partyMobile).trim() : null,
        partyAddress: data.partyAddress ? String(data.partyAddress).trim() : null,
        partyGst: data.partyGst ? String(data.partyGst).trim() : null,
        preparedBy: data.preparedBy ? String(data.preparedBy).trim() : null,
        issuedBy: data.issuedBy ? String(data.issuedBy).trim() : null,
        checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
        totalIssueQty,
        totalAmount,
        remarks: data.remarks ? String(data.remarks).trim() : null,
        items: {
          create: mapped,
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: {
          select: {
            id: true,
            partyName: true,
            phone: true,
            addressLine1: true,
            city: true,
            state: true,
            gstin: true,
          },
        },
      },
    });
  });
};

export const findMinsRepo = async (userId, query = {}) => {
  const {
    search = "",
    materialSku = "",
    productSku = "",
    lotNo = "",
    party = "",
    department = "",
    startDate = "",
    endDate = "",
    page = 1,
    limit = 20,
  } = query;

  const where = { userId };

  if (party && party !== "All") {
    where.partyName = { contains: String(party).trim(), mode: "insensitive" };
  }

  if (department && department !== "All") {
    where.department = { equals: String(department).trim(), mode: "insensitive" };
  }

  if (materialSku && materialSku !== "All") {
    where.items = {
      some: {
        OR: [
          { sku: { contains: String(materialSku).trim(), mode: "insensitive" } },
          { materialName: { contains: String(materialSku).trim(), mode: "insensitive" } },
        ],
      },
    };
  }

  const parsedStart = parseDateOrFallback(startDate);
  const parsedEnd = parseDateOrFallback(endDate);
  if (parsedStart || parsedEnd) {
    where.issueDate = {};
    if (parsedStart) where.issueDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.issueDate.lte = endOfDay;
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { minNo: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { refMaster: { contains: q, mode: "insensitive" } },
      { mioNo: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
      { preparedBy: { contains: q, mode: "insensitive" } },
      { issuedBy: { contains: q, mode: "insensitive" } },
      { checkedBy: { contains: q, mode: "insensitive" } },
      {
        items: {
          some: {
            OR: [
              { sku: { contains: q, mode: "insensitive" } },
              { materialName: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      },
    ];
  }

  const allMatching = await prisma.materialIssueNote.findMany({
    where,
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: {
        select: {
          id: true,
          partyName: true,
          phone: true,
          addressLine1: true,
          city: true,
          state: true,
          gstin: true,
        },
      },
    },
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
  });

  // Filter JSON lotDetails in-memory for lotNo & productSku if specified
  const lotQ = String(lotNo || "").trim().toLowerCase();
  const prodQ = String(productSku || "").trim().toLowerCase();

  const filtered = allMatching.filter((note) => {
    const lots = Array.isArray(note.lotDetails) ? note.lotDetails : [];
    if (lotQ) {
      const hasLot = lots.some((l) =>
        String(l?.lotNo || "").toLowerCase().includes(lotQ)
      );
      if (!hasLot) return false;
    }
    if (prodQ) {
      const hasProd = lots.some(
        (l) =>
          String(l?.productSku || "").toLowerCase().includes(prodQ) ||
          String(l?.masterSku || "").toLowerCase().includes(prodQ)
      );
      if (!hasProd) return false;
    }
    return true;
  });

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const notes = filtered.slice(skip, skip + limitNum);
  const sumIssueQty =
    Math.round(filtered.reduce((s, r) => s + (Number(r.totalIssueQty) || 0), 0) * 100) / 100;
  const sumTotalAmount =
    Math.round(filtered.reduce((s, r) => s + (Number(r.totalAmount) || 0), 0) * 100) / 100;

  return {
    notes,
    total,
    sumIssueQty,
    sumTotalAmount,
    page: pageNum,
    limit: limitNum,
  };
};

export const findMinByIdRepo = async (id, userId) => {
  return prisma.materialIssueNote.findFirst({
    where: { id, userId },
    include: {
      items: { orderBy: { itemNo: "asc" } },
      party: {
        select: {
          id: true,
          partyName: true,
          phone: true,
          addressLine1: true,
          city: true,
          state: true,
          gstin: true,
        },
      },
    },
  });
};

export const updateMinRepo = async (id, userId, data) => {
  const existing = await prisma.materialIssueNote.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  const { mapped, totalIssueQty, totalAmount } = computeMinTotals(data.items || []);

  return prisma.$transaction(async (tx) => {
    await tx.materialIssueNoteItem.deleteMany({
      where: { minId: id },
    });

    return tx.materialIssueNote.update({
      where: { id },
      data: {
        minNo: data.minNo ? String(data.minNo).trim() : existing.minNo,
        issueDate: parseDateOrFallback(data.issueDate, existing.issueDate),
        department: data.department !== undefined ? (data.department ? String(data.department).trim() : null) : existing.department,
        lotDetails: Array.isArray(data.lotDetails) ? data.lotDetails : existing.lotDetails,
        refNo: data.refNo !== undefined ? (data.refNo ? String(data.refNo).trim() : null) : existing.refNo,
        refMaster: data.refMaster !== undefined ? (data.refMaster ? String(data.refMaster).trim() : null) : existing.refMaster,
        mioNo: data.mioNo !== undefined ? (data.mioNo ? String(data.mioNo).trim() : null) : existing.mioNo,
        partyId: data.partyId !== undefined ? (data.partyId || null) : existing.partyId,
        partyName: data.partyName !== undefined ? (data.partyName ? String(data.partyName).trim() : null) : existing.partyName,
        partyMobile: data.partyMobile !== undefined ? (data.partyMobile ? String(data.partyMobile).trim() : null) : existing.partyMobile,
        partyAddress: data.partyAddress !== undefined ? (data.partyAddress ? String(data.partyAddress).trim() : null) : existing.partyAddress,
        partyGst: data.partyGst !== undefined ? (data.partyGst ? String(data.partyGst).trim() : null) : existing.partyGst,
        preparedBy: data.preparedBy !== undefined ? (data.preparedBy ? String(data.preparedBy).trim() : null) : existing.preparedBy,
        issuedBy: data.issuedBy !== undefined ? (data.issuedBy ? String(data.issuedBy).trim() : null) : existing.issuedBy,
        checkedBy: data.checkedBy !== undefined ? (data.checkedBy ? String(data.checkedBy).trim() : null) : existing.checkedBy,
        totalIssueQty,
        totalAmount,
        remarks: data.remarks !== undefined ? (data.remarks ? String(data.remarks).trim() : null) : existing.remarks,
        items: {
          create: mapped,
        },
      },
      include: {
        items: { orderBy: { itemNo: "asc" } },
        party: {
          select: {
            id: true,
            partyName: true,
            phone: true,
            addressLine1: true,
            city: true,
            state: true,
            gstin: true,
          },
        },
      },
    });
  });
};

export const deleteMinRepo = async (id, userId) => {
  const existing = await prisma.materialIssueNote.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  await prisma.materialIssueNote.delete({
    where: { id },
  });
  return existing;
};

export const getMinStaffUsersRepo = async (superAdminId) => {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { id: superAdminId },
        { ownerId: superAdminId },
        { createdById: superAdminId },
        { userMapping: { superAdminId } },
        { userMapping: { adminId: superAdminId } },
        { userMapping: { admin: { userMapping: { superAdminId } } } },
      ],
    },
    select: {
      id: true,
      fullName: true,
      username: true,
      role: true,
      department: true,
      departments: true,
    },
    orderBy: { fullName: "asc" },
  });

  return users;
};

export const getMinMetaRepo = async (userId) => {
  const [deptOptions, basketOptions, lots, variants] = await Promise.all([
    prisma.dropdownOption.findMany({
      where: { userId, field: "department", isActive: true },
      select: { value: true, label: true },
      orderBy: { label: "asc" },
    }),
    prisma.dropdownOption.findMany({
      where: { userId, field: "baskets", isActive: true },
      select: { value: true, label: true },
      orderBy: { label: "asc" },
    }),
    prisma.materialOrderDeskLot.findMany({
      where: { userId },
      select: {
        id: true,
        lotNo: true,
        masterSku: true,
        productSku: true,
        quantity: true,
        status: true,
      },
      orderBy: { createdAt: "desc" },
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
            masterSku: true,
            category: true,
            unit: true,
            hsnCode: true,
            gstRate: true,
            materialCost: true,
            dealerRate: true,
            retailRate: true,
            salesRate: true,
          },
        },
      },
      orderBy: { variantSku: "asc" },
    }),
  ]);

  const deptSet = new Set(DEFAULT_DEPARTMENTS);
  for (const opt of deptOptions) {
    if (opt.label) deptSet.add(opt.label);
  }
  const departments = Array.from(deptSet).sort((a, b) => a.localeCompare(b));

  const basketSet = new Set(["Basket A", "Basket B", "Hamper 1", "Gift Set B"]);
  for (const opt of basketOptions) {
    if (opt.label) basketSet.add(opt.label);
  }
  const baskets = Array.from(basketSet);

  const variantMaterials = variants
    .filter((v) => v.variantSku && v.variantSku.trim().length > 0)
    .map((v) => ({
      id: v.id,
      materialId: v.materialId,
      materialName: v.variantSku,
      masterSku: v.material?.masterSku || v.variantSku,
      sku: v.variantSku,
      category: v.material?.category || "",
      unit: v.material?.unit || "",
      hsnCode: v.material?.hsnCode || "",
      gstRate: Number(v.material?.gstRate) || 0,
      materialCost: Number(v.material?.materialCost) || 0,
      dealerRate: Number(v.material?.dealerRate) || 0,
      retailRate: Number(v.material?.retailRate) || 0,
      salesRate: Number(v.material?.salesRate) || 0,
    }));

  return { departments, baskets, lots, variantMaterials };
};

export const getMaterialStockAndTakasRepo = async (userId, sku, excludeMinId = null) => {
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) {
    return {
      realStock: 0,
      availableStock: 0,
      partyAvailableStock: 0,
      availableTakas: [],
    };
  }

  const [material, challanItems, returnDnItems, minItems] = await Promise.all([
    prisma.material.findFirst({
      where: {
        userId,
        OR: [
          { sku: { equals: cleanSku, mode: "insensitive" } },
          { masterSku: { equals: cleanSku, mode: "insensitive" } },
          { materialName: { equals: cleanSku, mode: "insensitive" } },
        ],
      },
      select: { id: true, openingStock: true, sku: true, materialName: true },
    }),
    prisma.materialPurchaseChallanItem.findMany({
      where: {
        challan: { userId },
        sku: { equals: cleanSku, mode: "insensitive" },
      },
      select: {
        id: true,
        receivedQty: true,
        realQty: true,
        rollDetails: true,
        challan: {
          select: {
            challanNo: true,
            challanDate: true,
            supplierId: true,
          },
        },
      },
    }),
    prisma.materialPurchaseDebitNoteItem.findMany({
      where: {
        debitNote: { userId, debitNoteType: "Return" },
        sku: { equals: cleanSku, mode: "insensitive" },
      },
      select: { qty: true },
    }),
    prisma.materialIssueNoteItem.findMany({
      where: {
        min: {
          userId,
          ...(excludeMinId ? { id: { not: excludeMinId } } : {}),
        },
        sku: { equals: cleanSku, mode: "insensitive" },
      },
      select: { issueQty: true, takaDetails: true },
    }),
  ]);

  const opening = Number(material?.openingStock) || 0;
  const receivedSum = challanItems.reduce((s, ci) => s + (Number(ci.receivedQty) || 0), 0);
  const returnSum = returnDnItems.reduce((s, ri) => s + (Number(ri.qty) || 0), 0);
  const issuedSum = minItems.reduce((s, mi) => s + (Number(mi.issueQty) || 0), 0);

  const realStock = Math.round(Math.max(0, opening + receivedSum - returnSum) * 100) / 100;
  const availableStock = Math.round(Math.max(0, realStock - issuedSum) * 100) / 100;

  // Collect already issued taka keys
  const issuedTakaKeys = new Set();
  for (const mi of minItems) {
    const list = Array.isArray(mi.takaDetails) ? mi.takaDetails : [];
    for (const t of list) {
      if (t?.takaId) issuedTakaKeys.add(String(t.takaId));
      if (t?.barcode) issuedTakaKeys.add(String(t.barcode));
    }
  }

  // Build availableTakas from challan rollDetails
  const availableTakas = [];
  let seq = 1;
  for (const ci of challanItems) {
    const rolls = Array.isArray(ci.rollDetails) ? ci.rollDetails : [];
    rolls.forEach((r, idx) => {
      const takaId = r.takaId || `${ci.id}-${idx + 1}`;
      const barcode = r.barcode || `${cleanSku.slice(0, 6).toUpperCase()}-${seq}`;
      if (issuedTakaKeys.has(takaId) || issuedTakaKeys.has(barcode)) return;
      const qty = Number(r.realQty || r.qty || 0);
      if (qty <= 0) return;
      availableTakas.push({
        takaId,
        takaNo: r.takaNo || `T-${seq}`,
        qty,
        width: r.width || "-",
        gsm: r.gsm || "-",
        barcode,
        source: "inventory",
        challanNo: ci.challan?.challanNo || "",
      });
      seq++;
    });
  }

  return {
    realStock,
    availableStock,
    partyAvailableStock: availableStock,
    availableTakas,
  };
};
