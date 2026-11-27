import prisma from "../config/prisma.js";

export const getUserChallanPrefix = (user) => {
  if (!user) return "PURC";

  let source = "";
  if (user.fullName && user.fullName.trim()) {
    const firstWord = user.fullName.trim().split(/\s+/)[0];
    source = firstWord;
  } else if (user.username && user.username.trim()) {
    const firstWord = user.username.trim().split(/[_\s@.]+/)[0];
    source = firstWord;
  } else if (user.email && user.email.includes("@")) {
    source = user.email.split("@")[0].trim();
  }

  const cleaned = source.replace(/[^a-zA-Z0-9]/g, "");
  if (!cleaned) return "PURC";

  return cleaned.slice(0, 4).toUpperCase();
};

export const getNextPurchaseChallanNoRepo = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, username: true, fullName: true },
  });

  const prefix = getUserChallanPrefix(user);

  const existingChallans = await prisma.purchaseChallan.findMany({
    where: { userId },
    select: { challanNo: true },
  });

  const existingNosUpper = new Set(
    existingChallans.map((c) => (c.challanNo || "").trim().toUpperCase())
  );

  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`^${escapedPrefix}-(\\d+)$`, "i");

  let maxSeq = 0;
  for (const c of existingChallans) {
    if (!c.challanNo) continue;
    const match = c.challanNo.trim().match(regex);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  let nextSeq = maxSeq + 1;
  while (existingNosUpper.has(`${prefix}-${nextSeq}`.toUpperCase())) {
    nextSeq++;
  }

  return `${prefix}-${nextSeq}`;
};

export const createPurchaseChallanRepo = async (userId, data, items) => {
  const totalOrderedQty = items.reduce((sum, item) => sum + (Number(item.orderedQty) || 0), 0);
  const totalReceivedQty = items.reduce((sum, item) => sum + (Number(item.receivedQty) || 0), 0);
  const totalAmount = items.reduce(
    (sum, item) => sum + (Number(item.receivedQty) || 0) * (Number(item.rate) || 0),
    0
  );

  return await prisma.purchaseChallan.create({
    data: {
      userId,
      supplierId: data.supplierId || null,
      supplierName: data.supplierName,
      contactNo: data.contactNo || null,
      challanNo: data.challanNo,
      partyChallanNo: data.partyChallanNo || null,
      challanDate: data.challanDate ? new Date(data.challanDate) : new Date(),
      partyChallanDate: data.partyChallanDate ? new Date(data.partyChallanDate) : null,
      challanFor: data.challanFor || "Purchase",
      stockIn: data.stockIn || "General",
      companyId: data.companyId || null,
      companyName: data.companyName || null,
      branchId: data.branchId || null,
      branchName: data.branchName || null,
      lotNo: data.lotNo || null,
      courierPartner: data.courierPartner || null,
      lrNo: data.lrNo || null,
      receivedBy: data.receivedBy || "Ramesh",
      checkedBy: data.checkedBy || "Ramesh",
      preparedBy: data.preparedBy || "Ramesh",
      totalOrderedQty,
      totalReceivedQty,
      totalAmount,
      additionalExpense: data.additionalExpense !== undefined ? Number(data.additionalExpense) || 0 : 0,
      additionalExpenses: Array.isArray(data.additionalExpenses) ? data.additionalExpenses : [],
      invoiceStatus: data.invoiceStatus || "Pending",
      items: {
        create: items.map((item, idx) => ({
          itemNo: item.itemNo || idx + 1,
          sku: item.sku,
          lotNo: item.lotNo || null,
          name: item.name,
          size: item.size || null,
          orderedQty: Number(item.orderedQty) || 0,
          pendingQty: item.pendingQty !== undefined ? Number(item.pendingQty) || 0 : 0,
          receivedQty: Number(item.receivedQty) || 0,
          rate: Number(item.rate) || 0,
          amount: (Number(item.receivedQty) || 0) * (Number(item.rate) || 0),
          poNo: item.poNo || null,
          partyChallanNo: item.partyChallanNo || null,
          receivedDate: item.receivedDate || null,
          remarks: item.remarks || null,
          printBarcode: item.printBarcode !== false,
        })),
      },
    },
    include: {
      items: {
        orderBy: { itemNo: "asc" },
      },
      supplier: true,
    },
  });
};

export const findPurchaseChallansRepo = async (userId, filters = {}) => {
  const {
    search,
    challanNo,
    partyChallanNo,
    supplierName,
    party,
    lotNo,
    productSku,
    selectedSku,
    startDate,
    endDate,
    invoiceStatus,
    challanFor,
    stockIn,
    page = 1,
    limit = 50,
  } = filters;

  const parseFilterDate = (dateStr) => {
    if (!dateStr || typeof dateStr !== "string") return null;
    const trimmed = dateStr.trim();
    if (!trimmed) return null;

    const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmyMatch) {
      const day = parseInt(dmyMatch[1], 10);
      const month = parseInt(dmyMatch[2], 10) - 1;
      const year = parseInt(dmyMatch[3], 10);
      return new Date(Date.UTC(year, month, day));
    }

    const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const month = parseInt(ymdMatch[2], 10) - 1;
      const day = parseInt(ymdMatch[3], 10);
      return new Date(Date.UTC(year, month, day));
    }

    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  };

  let challanDateFilter = undefined;
  const parsedStart = parseFilterDate(startDate);
  const parsedEnd = parseFilterDate(endDate);

  if (parsedStart && parsedEnd) {
    const startOfDay = new Date(parsedStart);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const endOfDay = new Date(parsedEnd);
    endOfDay.setUTCHours(23, 59, 59, 999);

    challanDateFilter = {
      gte: startOfDay,
      lte: endOfDay,
    };
  } else if (parsedStart) {
    const startOfDay = new Date(parsedStart);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const endOfDay = new Date(parsedStart);
    endOfDay.setUTCHours(23, 59, 59, 999);

    challanDateFilter = {
      gte: startOfDay,
      lte: endOfDay,
    };
  } else if (parsedEnd) {
    const endOfDay = new Date(parsedEnd);
    endOfDay.setUTCHours(23, 59, 59, 999);

    challanDateFilter = {
      lte: endOfDay,
    };
  }

  const searchTrimmed = typeof search === "string" ? search.trim() : "";
  let searchOrConditions = [];

  if (searchTrimmed) {
    searchOrConditions.push(
      { challanNo: { contains: searchTrimmed, mode: "insensitive" } },
      { partyChallanNo: { contains: searchTrimmed, mode: "insensitive" } },
      { supplierName: { contains: searchTrimmed, mode: "insensitive" } },
      { contactNo: { contains: searchTrimmed, mode: "insensitive" } },
      { lotNo: { contains: searchTrimmed, mode: "insensitive" } },
      { preparedBy: { contains: searchTrimmed, mode: "insensitive" } },
      { checkedBy: { contains: searchTrimmed, mode: "insensitive" } },
      { receivedBy: { contains: searchTrimmed, mode: "insensitive" } },
      { challanFor: { contains: searchTrimmed, mode: "insensitive" } },
      { stockIn: { contains: searchTrimmed, mode: "insensitive" } },
      { invoiceStatus: { contains: searchTrimmed, mode: "insensitive" } },
      { courierPartner: { contains: searchTrimmed, mode: "insensitive" } },
      { lrNo: { contains: searchTrimmed, mode: "insensitive" } },
      {
        supplier: {
          OR: [
            { partyName: { contains: searchTrimmed, mode: "insensitive" } },
            { city: { contains: searchTrimmed, mode: "insensitive" } },
            { state: { contains: searchTrimmed, mode: "insensitive" } },
            { phone: { contains: searchTrimmed, mode: "insensitive" } },
          ],
        },
      },
      {
        items: {
          some: {
            OR: [
              { sku: { contains: searchTrimmed, mode: "insensitive" } },
              { lotNo: { contains: searchTrimmed, mode: "insensitive" } },
              { name: { contains: searchTrimmed, mode: "insensitive" } },
              { poNo: { contains: searchTrimmed, mode: "insensitive" } },
              { partyChallanNo: { contains: searchTrimmed, mode: "insensitive" } },
              { remarks: { contains: searchTrimmed, mode: "insensitive" } },
            ],
          },
        },
      }
    );

    const parsedNum = parseFloat(searchTrimmed);
    if (!isNaN(parsedNum)) {
      searchOrConditions.push(
        { totalOrderedQty: parsedNum },
        { totalReceivedQty: parsedNum },
        { totalAmount: parsedNum }
      );
    }
  }

  const effectiveParty = (supplierName || party || "").trim();

  const where = {
    userId,
    ...(searchOrConditions.length > 0 ? { OR: searchOrConditions } : {}),
    ...(challanNo ? { challanNo: { contains: challanNo.trim(), mode: "insensitive" } } : {}),
    ...(partyChallanNo
      ? {
          OR: [
            { partyChallanNo: { contains: partyChallanNo.trim(), mode: "insensitive" } },
            {
              items: {
                some: { partyChallanNo: { contains: partyChallanNo.trim(), mode: "insensitive" } },
              },
            },
          ],
        }
      : {}),
    ...(effectiveParty
      ? {
          OR: [
            { supplierName: { contains: effectiveParty, mode: "insensitive" } },
            { supplier: { partyName: { contains: effectiveParty, mode: "insensitive" } } },
          ],
        }
      : {}),
    ...(lotNo
      ? {
          OR: [
            { lotNo: { contains: lotNo.trim(), mode: "insensitive" } },
            { items: { some: { lotNo: { contains: lotNo.trim(), mode: "insensitive" } } } },
          ],
        }
      : {}),
    ...(invoiceStatus && invoiceStatus !== "All"
      ? {
          invoiceStatus:
            invoiceStatus === "Pending"
              ? { in: ["Pending", "Not Invoiced"] }
              : invoiceStatus === "Complete"
              ? { in: ["Complete", "Invoiced"] }
              : invoiceStatus,
        }
      : {}),
    ...(challanFor && challanFor !== "All" ? { challanFor } : {}),
    ...(stockIn && stockIn !== "All" ? { stockIn } : {}),
    ...(challanDateFilter ? { challanDate: challanDateFilter } : {}),
    ...((productSku || (selectedSku && selectedSku !== "All"))
      ? {
          items: {
            some: {
              sku: {
                contains: (productSku || selectedSku).trim(),
                mode: "insensitive",
              },
            },
          },
        }
      : {}),
  };

  const skip = (Number(page) - 1) * Number(limit);

  const [challans, total, sumAggregate] = await Promise.all([
    prisma.purchaseChallan.findMany({
      where,
      include: {
        items: {
          orderBy: { itemNo: "asc" },
        },
        supplier: true,
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: Number(limit),
    }),
    prisma.purchaseChallan.count({ where }),
    prisma.purchaseChallan.aggregate({
      where,
      _sum: { totalReceivedQty: true },
    }),
  ]);

  return {
    challans,
    total,
    totalSumQty: sumAggregate?._sum?.totalReceivedQty || 0,
    page: Number(page),
    limit: Number(limit),
  };
};

export const findPurchaseChallanByIdRepo = async (id, userId) => {
  return await prisma.purchaseChallan.findFirst({
    where: {
      id,
      userId,
    },
    include: {
      items: {
        orderBy: { itemNo: "asc" },
      },
      supplier: true,
    },
  });
};

export const updatePurchaseChallanRepo = async (id, userId, data, items) => {
  const totalOrderedQty = items
    ? items.reduce((sum, item) => sum + (Number(item.orderedQty) || 0), 0)
    : undefined;
  const totalReceivedQty = items
    ? items.reduce((sum, item) => sum + (Number(item.receivedQty) || 0), 0)
    : undefined;
  const totalAmount = items
    ? items.reduce(
        (sum, item) => sum + (Number(item.receivedQty) || 0) * (Number(item.rate) || 0),
        0
      )
    : undefined;

  return await prisma.$transaction(async (tx) => {
    if (items) {
      await tx.purchaseChallanItem.deleteMany({
        where: { challanId: id },
      });
    }

    return await tx.purchaseChallan.update({
      where: { id, userId },
      data: {
        ...(data.challanNo !== undefined ? { challanNo: data.challanNo } : {}),
        ...(data.supplierId !== undefined ? { supplierId: data.supplierId } : {}),
        ...(data.supplierName !== undefined ? { supplierName: data.supplierName } : {}),
        ...(data.contactNo !== undefined ? { contactNo: data.contactNo } : {}),
        ...(data.partyChallanNo !== undefined ? { partyChallanNo: data.partyChallanNo } : {}),
        ...(data.challanDate ? { challanDate: new Date(data.challanDate) } : {}),
        ...(data.partyChallanDate !== undefined
          ? {
              partyChallanDate: data.partyChallanDate ? new Date(data.partyChallanDate) : null,
            }
          : {}),
        ...(data.challanFor !== undefined ? { challanFor: data.challanFor } : {}),
        ...(data.stockIn !== undefined ? { stockIn: data.stockIn } : {}),
        ...(data.companyId !== undefined ? { companyId: data.companyId || null } : {}),
        ...(data.companyName !== undefined ? { companyName: data.companyName || null } : {}),
        ...(data.branchId !== undefined ? { branchId: data.branchId || null } : {}),
        ...(data.branchName !== undefined ? { branchName: data.branchName || null } : {}),
        ...(data.lotNo !== undefined ? { lotNo: data.lotNo } : {}),
        ...(data.courierPartner !== undefined ? { courierPartner: data.courierPartner } : {}),
        ...(data.lrNo !== undefined ? { lrNo: data.lrNo } : {}),
        ...(data.receivedBy !== undefined ? { receivedBy: data.receivedBy } : {}),
        ...(data.checkedBy !== undefined ? { checkedBy: data.checkedBy } : {}),
        ...(data.preparedBy !== undefined ? { preparedBy: data.preparedBy } : {}),
        ...(data.invoiceStatus !== undefined ? { invoiceStatus: data.invoiceStatus } : {}),
        ...(data.additionalExpense !== undefined
          ? { additionalExpense: Number(data.additionalExpense) || 0 }
          : {}),
        ...(data.additionalExpenses !== undefined
          ? { additionalExpenses: Array.isArray(data.additionalExpenses) ? data.additionalExpenses : [] }
          : {}),
        ...(totalOrderedQty !== undefined ? { totalOrderedQty } : {}),
        ...(totalReceivedQty !== undefined ? { totalReceivedQty } : {}),
        ...(totalAmount !== undefined ? { totalAmount } : {}),
        ...(items
          ? {
              items: {
                create: items.map((item, idx) => ({
                  itemNo: item.itemNo || idx + 1,
                  sku: item.sku,
                  lotNo: item.lotNo || null,
                  name: item.name,
                  size: item.size || null,
                  orderedQty: Number(item.orderedQty) || 0,
                  pendingQty: item.pendingQty !== undefined ? Number(item.pendingQty) || 0 : 0,
                  receivedQty: Number(item.receivedQty) || 0,
                  rate: Number(item.rate) || 0,
                  amount: (Number(item.receivedQty) || 0) * (Number(item.rate) || 0),
                  poNo: item.poNo || null,
                  partyChallanNo: item.partyChallanNo || null,
                  receivedDate: item.receivedDate || null,
                  remarks: item.remarks || null,
                  printBarcode: item.printBarcode !== false,
                })),
              },
            }
          : {}),
      },
      include: {
        items: {
          orderBy: { itemNo: "asc" },
        },
        supplier: true,
      },
    });
  });
};

export const deletePurchaseChallanRepo = async (id, userId) => {
  return await prisma.purchaseChallan.delete({
    where: {
      id,
      userId,
    },
  });
};

export const searchProductSkusRepo = async (userId, search = "") => {
  const query = (search || "").trim();

  const results = [];
  const seen = new Set();

  const addProduct = (p) => {
    if (p.masterSku && !seen.has(p.masterSku.toUpperCase())) {
      seen.add(p.masterSku.toUpperCase());
      results.push({ sku: p.masterSku, name: p.productName || "", rate: Number(p.mrp) || 0 });
    }
  };

  const addVariant = (v) => {
    if (v.variantSku && !seen.has(v.variantSku.toUpperCase())) {
      seen.add(v.variantSku.toUpperCase());
      results.push({ sku: v.variantSku, name: v.product?.productName || "", rate: Number(v.product?.mrp) || 0 });
    }
  };

  const addMaterial = (m) => {
    if (m.masterSku && !seen.has(m.masterSku.toUpperCase())) {
      seen.add(m.masterSku.toUpperCase());
      results.push({ sku: m.masterSku, name: m.materialName || "", rate: Number(m.materialCost) || 0 });
    }
  };

  const addChallanItem = (c) => {
    if (c.sku && !seen.has(c.sku.toUpperCase())) {
      seen.add(c.sku.toUpperCase());
      results.push({ sku: c.sku, name: c.name || "", rate: Number(c.rate) || 0 });
    }
  };

  const addGenericSku = (sku) => {
    if (sku && !seen.has(sku.toUpperCase())) {
      seen.add(sku.toUpperCase());
      results.push({ sku, name: "", rate: 0 });
    }
  };

  if (!query) {
    // 1. User specific items
    const [products, variants, materials, previousChallanItems, myntraItems, asinItems] = await Promise.all([
      prisma.product.findMany({
        where: { userId, isActive: true },
        take: 15,
        select: { id: true, masterSku: true, productName: true, mrp: true },
      }),
      prisma.productVariant.findMany({
        where: { product: { userId, isActive: true } },
        take: 15,
        select: { id: true, variantSku: true, product: { select: { productName: true, mrp: true } } },
      }),
      prisma.material.findMany({
        where: { userId, isActive: true },
        take: 15,
        select: { id: true, masterSku: true, materialName: true, materialCost: true },
      }),
      prisma.purchaseChallanItem.findMany({
        where: { challan: { userId } },
        take: 15,
        select: { sku: true, name: true, rate: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.myntraImport.findMany({
        where: { userId },
        take: 10,
        select: { sellerSku: true },
      }),
      prisma.asinImport.findMany({
        where: { userId },
        take: 10,
        select: { sku: true },
      }),
    ]);

    products.forEach(addProduct);
    variants.forEach(addVariant);
    materials.forEach(addMaterial);
    previousChallanItems.forEach(addChallanItem);
    myntraItems.forEach(m => addGenericSku(m.sellerSku));
    asinItems.forEach(a => addGenericSku(a.sku));

    // If fewer than 25 items found for this user, supplement with all active products in system
    if (results.length < 25) {
      const remaining = 25 - results.length;
      const [globalProducts, globalVariants, globalMaterials] = await Promise.all([
        prisma.product.findMany({
          where: { isActive: true },
          take: remaining,
          select: { id: true, masterSku: true, productName: true, mrp: true },
        }),
        prisma.productVariant.findMany({
          where: { product: { isActive: true } },
          take: remaining,
          select: { id: true, variantSku: true, product: { select: { productName: true, mrp: true } } },
        }),
        prisma.material.findMany({
          where: { isActive: true },
          take: remaining,
          select: { id: true, masterSku: true, materialName: true, materialCost: true },
        }),
      ]);

      globalProducts.forEach(addProduct);
      globalVariants.forEach(addVariant);
      globalMaterials.forEach(addMaterial);
    }

    return results.slice(0, 25);
  }

  // With search query
  const [products, variants, materials, previousChallanItems, myntraItems, asinItems] = await Promise.all([
    prisma.product.findMany({
      where: {
        userId,
        isActive: true,
        OR: [
          { masterSku: { contains: query, mode: "insensitive" } },
          { productName: { contains: query, mode: "insensitive" } },
        ],
      },
      take: 20,
      select: { id: true, masterSku: true, productName: true, mrp: true },
    }),
    prisma.productVariant.findMany({
      where: {
        product: { userId, isActive: true },
        variantSku: { contains: query, mode: "insensitive" },
      },
      take: 20,
      select: { id: true, variantSku: true, product: { select: { productName: true, mrp: true } } },
    }),
    prisma.material.findMany({
      where: {
        userId,
        isActive: true,
        OR: [
          { masterSku: { contains: query, mode: "insensitive" } },
          { materialName: { contains: query, mode: "insensitive" } },
        ],
      },
      take: 20,
      select: { id: true, masterSku: true, materialName: true, materialCost: true },
    }),
    prisma.purchaseChallanItem.findMany({
      where: {
        challan: { userId },
        OR: [
          { sku: { contains: query, mode: "insensitive" } },
          { name: { contains: query, mode: "insensitive" } },
        ],
      },
      take: 20,
      select: { sku: true, name: true, rate: true },
    }),
    prisma.myntraImport.findMany({
      where: {
        userId,
        sellerSku: { contains: query, mode: "insensitive" },
      },
      take: 20,
      select: { sellerSku: true },
    }),
    prisma.asinImport.findMany({
      where: {
        userId,
        sku: { contains: query, mode: "insensitive" },
      },
      take: 20,
      select: { sku: true },
    }),
  ]);

  products.forEach(addProduct);
  variants.forEach(addVariant);
  materials.forEach(addMaterial);
  previousChallanItems.forEach(addChallanItem);
  myntraItems.forEach(m => addGenericSku(m.sellerSku));
  asinItems.forEach(a => addGenericSku(a.sku));

  // If fewer than 25 items matched for this user, search globally across all products/variants/materials in system
  if (results.length < 25) {
    const remaining = 25 - results.length;
    const [globalProducts, globalVariants, globalMaterials, globalChallanItems] = await Promise.all([
      prisma.product.findMany({
        where: {
          isActive: true,
          OR: [
            { masterSku: { contains: query, mode: "insensitive" } },
            { productName: { contains: query, mode: "insensitive" } },
          ],
        },
        take: remaining,
        select: { id: true, masterSku: true, productName: true, mrp: true },
      }),
      prisma.productVariant.findMany({
        where: {
          product: { isActive: true },
          variantSku: { contains: query, mode: "insensitive" },
        },
        take: remaining,
        select: { id: true, variantSku: true, product: { select: { productName: true, mrp: true } } },
      }),
      prisma.material.findMany({
        where: {
          isActive: true,
          OR: [
            { masterSku: { contains: query, mode: "insensitive" } },
            { materialName: { contains: query, mode: "insensitive" } },
          ],
        },
        take: remaining,
        select: { id: true, masterSku: true, materialName: true, materialCost: true },
      }),
      prisma.purchaseChallanItem.findMany({
        where: {
          OR: [
            { sku: { contains: query, mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
          ],
        },
        take: remaining,
        select: { sku: true, name: true, rate: true },
      }),
    ]);

    globalProducts.forEach(addProduct);
    globalVariants.forEach(addVariant);
    globalMaterials.forEach(addMaterial);
    globalChallanItems.forEach(addChallanItem);
  }

  return results.slice(0, 25);
};

export const findSupplierPendingOrdersRepo = async (userId, supplierId) => {
  if (!supplierId) return [];

  // 1. Fetch party to get partyName
  const party = await prisma.party.findFirst({
    where: { id: supplierId, userId },
  });

  const partyName = party?.partyName?.trim() || "";

  // 2. Fetch real PurchaseOrder records matching this user and supplier
  const purchaseOrders = await prisma.purchaseOrder.findMany({
    where: {
      userId,
      OR: [
        { supplierId },
        ...(partyName ? [{ supplierName: { contains: partyName, mode: "insensitive" } }] : []),
      ],
      status: { notIn: ["Received", "Cancelled"] },
      totalPendingQty: { gt: 0 },
    },
    include: {
      items: true,
    },
    orderBy: { orderDate: "desc" },
    take: 30,
  });

  const results = [];
  let seq = 1;

  for (const po of purchaseOrders) {
    if (po.items && po.items.length > 0) {
      for (const it of po.items) {
        if ((it.pendingQty || it.orderedQty) <= 0) continue;
        results.push({
          id: `${po.id}-${it.id}`,
          no: seq++,
          lotNo: it.lotNo || po.lotNo || null,
          orderNo: po.orderNo,
          poNo: po.orderNo,
          totalQty: it.orderedQty || 0,
          pendingQty: it.pendingQty !== undefined ? it.pendingQty : it.orderedQty,
          sku: it.sku || "",
          size: it.size || "",
          rate: it.rate || 0,
          detail: it.name || `Order: ${po.orderNo}`,
        });
      }
    } else {
      results.push({
        id: po.id,
        no: seq++,
        lotNo: po.lotNo || null,
        orderNo: po.orderNo,
        poNo: po.orderNo,
        totalQty: po.totalOrderedQty || 0,
        pendingQty: po.totalPendingQty || po.totalOrderedQty || 0,
        sku: "",
        size: "",
        rate: 0,
        detail: `Order: ${po.orderNo}`,
      });
    }
  }

  // 3. Also fetch RequestedPOs matching this user and supplier
  const requestedPOs = await prisma.requestedPO.findMany({
    where: {
      userId,
      status: { in: ["Uploaded", "Pending", "Processed"] },
      ...(partyName ? { storeName: { contains: partyName, mode: "insensitive" } } : {}),
    },
    take: 30,
    orderBy: { createdAt: "desc" },
  });

  for (const po of requestedPOs) {
    let itemsArr = [];
    try {
      itemsArr = typeof po.items === "string" ? JSON.parse(po.items) : (po.items || []);
    } catch {
      itemsArr = [];
    }

    if (itemsArr.length > 0) {
      for (const it of itemsArr) {
        results.push({
          id: `${po.id}-${seq}`,
          no: seq++,
          lotNo: it.lotNo || it.lot_no || it.LotNo || null,
          orderNo: po.poNumber,
          poNo: po.poNumber,
          totalQty: Number(it.quantity || it.orderedQty || it.qty) || 0,
          pendingQty: Number(it.pendingQty || it.quantity || it.orderedQty || it.qty) || 0,
          sku: it.sku || it.SKU || "",
          size: it.size || it.Size || "",
          rate: Number(it.rate || it.price) || 0,
          detail: it.name || it.description || it.detail || "",
        });
      }
    } else {
      results.push({
        id: po.id,
        no: seq++,
        lotNo: null,
        orderNo: po.poNumber,
        poNo: po.poNumber,
        totalQty: po.totalQuantity || 0,
        pendingQty: po.totalQuantity || 0,
        sku: "",
        size: "",
        rate: 0,
        detail: `PO: ${po.poNumber}`,
      });
    }
  }

  return results;
};
