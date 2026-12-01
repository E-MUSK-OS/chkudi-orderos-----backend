import prisma from "../config/prisma.js";

const FORECAST_HORIZONS = [15, 30, 45, 60, 90, 120];

function parseDateBounds(startDate, endDate) {
  const now = new Date();
  let start = startDate ? new Date(startDate) : null;
  let end = endDate ? new Date(endDate) : null;

  if (!start || Number.isNaN(start.getTime())) {
    start = new Date(now);
    start.setDate(start.getDate() - 29);
  }
  if (!end || Number.isNaN(end.getTime())) {
    end = new Date(now);
  }

  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  if (start > end) {
    const tmp = start;
    start = end;
    end = tmp;
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const days = Math.max(
    1,
    Math.round((end.getTime() - start.getTime() + 1) / msPerDay)
  );

  return { start, end, days };
}

function buildVariantGrouping(variant, product) {
  const attrs = Array.isArray(variant.attributes) ? variant.attributes : [];
  let sizeLabel = "";
  const nonSizeAttrs = [];

  for (const attr of attrs) {
    const name = String(attr.productAttribute?.attributeName || "").trim();
    const val = String(attr.attributeValue || "").trim();
    if (!val) continue;
    if (/size/i.test(name)) {
      sizeLabel = val;
    } else {
      nonSizeAttrs.push(val);
    }
  }

  const variantSku = String(variant.variantSku || "").trim();
  const masterSku = String(product.masterSku || "").trim();

  let parentProductSku = "";
  if (nonSizeAttrs.length > 0) {
    parentProductSku = `${masterSku}-${nonSizeAttrs.join("-")}`;
  } else if (sizeLabel && variantSku.toLowerCase().endsWith(`-${sizeLabel.toLowerCase()}`)) {
    parentProductSku = variantSku.slice(0, -(sizeLabel.length + 1)) || masterSku || variantSku;
  } else {
    parentProductSku = variantSku || masterSku;
  }

  if (!sizeLabel) {
    if (
      parentProductSku &&
      variantSku.toLowerCase().startsWith(`${parentProductSku.toLowerCase()}-`)
    ) {
      sizeLabel = variantSku.slice(parentProductSku.length + 1);
    } else {
      sizeLabel = "Standard";
    }
  }

  return { parentProductSku, sizeLabel };
}

function computeRequiredByHorizon(avgPerDay, stock, inProd) {
  const effectiveStock = stock + Math.max(0, inProd);
  const result = {};
  for (const h of FORECAST_HORIZONS) {
    result[h] = Math.max(0, Math.floor(avgPerDay * h - effectiveStock));
  }
  return result;
}

export const getSalesStockForecastingRepo = async (userId, filters = {}) => {
  const {
    startDate,
    endDate,
    category = "",
    masterSku = "",
    productSku = "",
    includeAllCompany = "false",
  } = filters;

  const { start, end, days } = parseDateBounds(startDate, endDate);
  const includeAll = String(includeAllCompany).toLowerCase() === "true";

  const [products, skuMappings, companies] = await Promise.all([
    prisma.product.findMany({
      where: { userId, isActive: true },
      select: {
        id: true,
        productName: true,
        masterSku: true,
        sku: true,
        category: true,
        variants: {
          where: { isActive: true },
          select: {
            id: true,
            variantSku: true,
            asin: true,
            myntraSku: true,
            fsnCode: true,
            inventories: {
              select: {
                availableStock: true,
                incomingStock: true,
              },
            },
            attributes: {
              select: {
                attributeValue: true,
                productAttribute: { select: { attributeName: true } },
              },
            },
          },
        },
      },
      orderBy: { masterSku: "asc" },
    }),
    prisma.skuMapping.findMany({
      where: { userId },
      select: {
        shortSku: true,
        barcodeSku: true,
        ordercookSku: true,
        fullSku: true,
        asinBarcode: true,
      },
    }),
    prisma.company.findMany({
      where: { userId },
      select: { id: true, isDefault: true },
    }),
  ]);

  const defaultCompany = companies.find((c) => c.isDefault) || null;
  const invoiceWhere = {
    userId,
    invoiceDate: { gte: start, lte: end },
  };
  if (!includeAll && defaultCompany) {
    invoiceWhere.companyId = defaultCompany.id;
  }

  const [
    salesInvoiceItems,
    orderItems,
    amazonOrders,
    flipkartOrders,
    pendingSalesOrderItems,
    pendingPurchaseOrderItems,
  ] = await Promise.all([
    prisma.salesInvoiceItem.findMany({
      where: { invoice: invoiceWhere },
      select: { sku: true, quantity: true },
    }),
    prisma.orderItem.findMany({
      where: {
        order: {
          userId,
          status: { not: "CANCELLED" },
          OR: [
            { purchaseDate: { gte: start, lte: end } },
            { purchaseDate: null, createdAt: { gte: start, lte: end } },
          ],
        },
      },
      select: {
        productVariantId: true,
        sku: true,
        sellerSku: true,
        asin: true,
        quantity: true,
      },
    }),
    prisma.amazonOrder.findMany({
      where: {
        userId,
        createdAt: { gte: start, lte: end },
      },
      select: { sellerSku: true, asin: true },
    }),
    prisma.flipkartOrder.findMany({
      where: {
        userId,
        createdAt: { gte: start, lte: end },
      },
      select: { sku: true, fsn: true, totalQuantity: true },
    }),
    prisma.salesOrderItem.findMany({
      where: {
        salesOrder: {
          userId,
          deliveryStatus: { notIn: ["Delivered", "Cancelled"] },
        },
        pendingQty: { gt: 0 },
      },
      select: { sku: true, pendingQty: true },
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        order: {
          userId,
          status: { notIn: ["Completed", "Cancelled"] },
        },
        pendingQty: { gt: 0 },
      },
      select: { sku: true, pendingQty: true },
    }),
  ]);

  // Build SKU -> Variant ID lookup
  const variantById = new Map();
  const variantIdByKey = new Map();
  const mappingTargetByAlias = new Map();

  for (const m of skuMappings) {
    const target = String(
      m.fullSku || m.ordercookSku || m.barcodeSku || m.shortSku || ""
    )
      .trim()
      .toLowerCase();
    if (!target) continue;
    if (m.shortSku) mappingTargetByAlias.set(m.shortSku.trim().toLowerCase(), target);
    if (m.barcodeSku) mappingTargetByAlias.set(m.barcodeSku.trim().toLowerCase(), target);
    if (m.asinBarcode) mappingTargetByAlias.set(m.asinBarcode.trim().toLowerCase(), target);
    if (m.ordercookSku) mappingTargetByAlias.set(m.ordercookSku.trim().toLowerCase(), target);
  }

  for (const p of products) {
    for (const v of p.variants) {
      variantById.set(v.id, { variant: v, product: p });
      const keys = [v.variantSku, v.asin, v.myntraSku, v.fsnCode].filter(Boolean);
      for (const k of keys) {
        const lk = String(k).trim().toLowerCase();
        if (!variantIdByKey.has(lk)) variantIdByKey.set(lk, v.id);
      }
    }
  }

  const resolveVariantId = (...candidates) => {
    for (const c of candidates) {
      if (!c) continue;
      const lk = String(c).trim().toLowerCase();
      if (variantIdByKey.has(lk)) return variantIdByKey.get(lk);
      const mapped = mappingTargetByAlias.get(lk);
      if (mapped && variantIdByKey.has(mapped)) return variantIdByKey.get(mapped);
    }
    return null;
  };

  const saleQtyByVariant = new Map();
  const addSale = (vid, qty) => {
    if (!vid || !qty) return;
    saleQtyByVariant.set(vid, (saleQtyByVariant.get(vid) || 0) + Number(qty || 0));
  };

  for (const item of salesInvoiceItems) {
    addSale(resolveVariantId(item.sku), item.quantity);
  }
  for (const item of orderItems) {
    const vid =
      (item.productVariantId && variantById.has(item.productVariantId)
        ? item.productVariantId
        : null) || resolveVariantId(item.sku, item.sellerSku, item.asin);
    addSale(vid, item.quantity);
  }
  for (const item of amazonOrders) {
    addSale(resolveVariantId(item.sellerSku, item.asin), 1);
  }
  for (const item of flipkartOrders) {
    addSale(resolveVariantId(item.sku, item.fsn), item.totalQuantity || 1);
  }

  const pendingSoByVariant = new Map();
  for (const item of pendingSalesOrderItems) {
    const vid = resolveVariantId(item.sku);
    if (vid) {
      pendingSoByVariant.set(
        vid,
        (pendingSoByVariant.get(vid) || 0) + Number(item.pendingQty || 0)
      );
    }
  }

  const pendingPoByVariant = new Map();
  for (const item of pendingPurchaseOrderItems) {
    const vid = resolveVariantId(item.sku);
    if (vid) {
      pendingPoByVariant.set(
        vid,
        (pendingPoByVariant.get(vid) || 0) + Number(item.pendingQty || 0)
      );
    }
  }

  // Group into parent Product SKU rows with Size-wise children
  const categorySet = new Set();
  const masterSkuSet = new Set();
  const productSkuSet = new Set();
  const groupsMap = new Map();

  for (const p of products) {
    if (p.category) categorySet.add(p.category);
    if (p.masterSku) masterSkuSet.add(p.masterSku);

    for (const v of p.variants) {
      const { parentProductSku, sizeLabel } = buildVariantGrouping(v, p);
      if (parentProductSku) productSkuSet.add(parentProductSku);

      const groupKey = `${p.id}::${parentProductSku}`;
      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          id: groupKey,
          productSku: parentProductSku,
          masterSku: p.masterSku,
          productName: p.productName,
          category: p.category || "Uncategorized",
          sizes: [],
        });
      }

      const stock = v.inventories.reduce(
        (sum, inv) => sum + Number(inv.availableStock || 0),
        0
      );
      const incoming = v.inventories.reduce(
        (sum, inv) => sum + Number(inv.incomingStock || 0),
        0
      );
      const pendingPo = pendingPoByVariant.get(v.id) || 0;
      const pendingSo = pendingSoByVariant.get(v.id) || 0;
      const inProd = incoming + pendingPo - pendingSo;
      const sale = saleQtyByVariant.get(v.id) || 0;
      const avgPerDay = Number((sale / days).toFixed(2));
      const stockDays = avgPerDay > 0 ? Math.floor(Math.max(0, stock) / avgPerDay) : 0;
      const requiredIn = computeRequiredByHorizon(avgPerDay, stock, inProd);

      groupsMap.get(groupKey).sizes.push({
        id: v.id,
        variantSku: v.variantSku,
        size: sizeLabel,
        sale,
        avgPerDay,
        stock,
        inProd,
        stockDays,
        requiredIn,
      });
    }
  }

  const catFilter = String(category || "").trim().toLowerCase();
  const masterFilter = String(masterSku || "").trim().toLowerCase();
  const prodSkuFilter = String(productSku || "").trim().toLowerCase();

  let rows = Array.from(groupsMap.values()).map((g) => {
    const totalSale = g.sizes.reduce((s, x) => s + x.sale, 0);
    const totalStock = g.sizes.reduce((s, x) => s + x.stock, 0);
    const totalInProd = g.sizes.reduce((s, x) => s + x.inProd, 0);
    const avgSalePerDay = Number((totalSale / days).toFixed(2));
    const stockDays =
      avgSalePerDay > 0 ? Math.floor(Math.max(0, totalStock) / avgSalePerDay) : 0;
    const prodDay =
      avgSalePerDay > 0
        ? Math.floor(Math.max(0, totalStock + totalInProd) / avgSalePerDay)
        : 0;
    const requiredIn = computeRequiredByHorizon(avgSalePerDay, totalStock, totalInProd);

    const sortedSizes = [...g.sizes].sort((a, b) =>
      a.size.localeCompare(b.size, undefined, { numeric: true, sensitivity: "base" })
    );

    return {
      id: g.id,
      productSku: g.productSku,
      masterSku: g.masterSku,
      productName: g.productName,
      category: g.category,
      totalSale,
      avgSalePerDay,
      stock: totalStock,
      inProd: totalInProd,
      stockDays,
      prodDay,
      requiredIn,
      sizesCount: sortedSizes.length,
      sizes: sortedSizes,
    };
  });

  if (catFilter && catFilter !== "all") {
    rows = rows.filter((r) => r.category.toLowerCase() === catFilter);
  }
  if (masterFilter && masterFilter !== "all") {
    rows = rows.filter((r) => r.masterSku.toLowerCase() === masterFilter);
  }
  if (prodSkuFilter && prodSkuFilter !== "all") {
    rows = rows.filter((r) => r.productSku.toLowerCase() === prodSkuFilter);
  }

  rows.sort((a, b) => b.totalSale - a.totalSale || a.productSku.localeCompare(b.productSku));

  return {
    meta: {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      days,
      includeAllCompany: includeAll,
      totalRows: rows.length,
    },
    filterOptions: {
      categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
      masterSkus: Array.from(masterSkuSet).sort((a, b) => a.localeCompare(b)),
      productSkus: Array.from(productSkuSet).sort((a, b) => a.localeCompare(b)),
    },
    rows,
  };
};

const APPAREL_SIZE_ORDER = [
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "2XL",
  "3XL",
  "4XL",
  "5XL",
  "6XL",
  "FREE",
  "STANDARD",
];

function compareSizes(a, b) {
  const ua = String(a || "").trim().toUpperCase();
  const ub = String(b || "").trim().toUpperCase();
  const ia = APPAREL_SIZE_ORDER.indexOf(ua);
  const ib = APPAREL_SIZE_ORDER.indexOf(ub);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;

  const na = Number(ua);
  const nb = Number(ub);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  if (Number.isFinite(na)) return -1;
  if (Number.isFinite(nb)) return 1;

  return ua.localeCompare(ub, undefined, { numeric: true, sensitivity: "base" });
}

export const getProductRateReportRepo = async (userId, filters = {}) => {
  const {
    masterSku = "",
    search = "",
    category = "",
  } = filters;

  const products = await prisma.product.findMany({
    where: { userId, isActive: true },
    select: {
      id: true,
      productName: true,
      masterSku: true,
      sku: true,
      category: true,
      dealerRate: true,
      retailRate: true,
      variants: {
        where: { isActive: true },
        select: {
          id: true,
          variantSku: true,
          attributes: {
            select: {
              attributeValue: true,
              productAttribute: { select: { attributeName: true } },
            },
          },
        },
      },
    },
    orderBy: { masterSku: "asc" },
  });

  const masterSkuSet = new Set();
  const categorySet = new Set();

  const masterFilter = String(masterSku || "").trim().toLowerCase();
  const catFilter = String(category || "").trim().toLowerCase();
  const q = String(search || "").trim().toLowerCase();

  let rows = [];
  const allSizesSet = new Set();

  for (const p of products) {
    if (p.masterSku) masterSkuSet.add(p.masterSku);
    if (p.category) categorySet.add(p.category);

    const dealerRate = Number(p.dealerRate || 0);
    const retailRate = Number(p.retailRate || 0);

    const sizeSetForProduct = new Set();
    const rateBySize = {};
    const childrenMap = new Map();

    if (p.variants.length === 0) {
      sizeSetForProduct.add("Standard");
      rateBySize["Standard"] = { dealerRate, retailRate };
    } else {
      for (const v of p.variants) {
        const { parentProductSku, sizeLabel } = buildVariantGrouping(v, p);
        const sizeKey = sizeLabel || "Standard";
        sizeSetForProduct.add(sizeKey);

        if (!rateBySize[sizeKey]) {
          rateBySize[sizeKey] = { dealerRate, retailRate };
        }

        const childKey = parentProductSku || v.variantSku;
        if (!childrenMap.has(childKey)) {
          childrenMap.set(childKey, {
            id: `${p.id}::${childKey}`,
            productSku: childKey,
            rateBySize: {},
          });
        }
        childrenMap.get(childKey).rateBySize[sizeKey] = {
          dealerRate,
          retailRate,
        };
      }
    }

    const sizes = Array.from(sizeSetForProduct).sort(compareSizes);
    const children = Array.from(childrenMap.values()).sort((a, b) =>
      a.productSku.localeCompare(b.productSku)
    );

    rows.push({
      id: p.id,
      masterSku: p.masterSku,
      productName: p.productName,
      category: p.category || "Uncategorized",
      sizes,
      avgDealerRate: dealerRate,
      avgRetailRate: retailRate,
      rateBySize,
      children,
    });
  }

  if (masterFilter && masterFilter !== "all") {
    rows = rows.filter((r) => r.masterSku.toLowerCase() === masterFilter);
  }
  if (catFilter && catFilter !== "all") {
    rows = rows.filter((r) => r.category.toLowerCase() === catFilter);
  }
  if (q) {
    rows = rows.filter(
      (r) =>
        r.masterSku.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.children.some((c) => c.productSku.toLowerCase().includes(q))
    );
  }

  for (const r of rows) {
    for (const s of r.sizes) {
      allSizesSet.add(s);
    }
  }

  const allSizes = Array.from(allSizesSet).sort(compareSizes);

  return {
    filterOptions: {
      masterSkus: Array.from(masterSkuSet).sort((a, b) => a.localeCompare(b)),
      categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
    },
    allSizes,
    rows,
  };
};
