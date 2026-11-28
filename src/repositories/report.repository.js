import prisma from "../config/prisma.js";

function parseDateRange(startDate, endDate) {
  const range = {};
  if (startDate) {
    const d = new Date(startDate);
    if (!isNaN(d.getTime())) range.gte = d;
  }
  if (endDate) {
    const d = new Date(endDate);
    if (!isNaN(d.getTime())) {
      d.setUTCHours(23, 59, 59, 999);
      range.lte = d;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
}

async function getSkuLookup(userId) {
  const [mappings, variants] = await Promise.all([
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
    prisma.productVariant.findMany({
      where: { product: { userId } },
      select: {
        variantSku: true,
        asin: true,
        myntraSku: true,
        fsnCode: true,
        imageUrl: true,
        imgfileurl: true,
        product: { select: { masterSku: true, category: true, imageUrl: true, imgfileurl: true } },
        inventories: { select: { availableStock: true } },
      },
    }),
  ]);

  const mapByMarketplaceSku = new Map();
  const categoryByMarketplaceSku = new Map();
  for (const m of mappings) {
    const target = m.fullSku || m.ordercookSku || m.barcodeSku || m.shortSku || "";
    if (m.shortSku) mapByMarketplaceSku.set(m.shortSku.toLowerCase(), target);
    if (m.barcodeSku) mapByMarketplaceSku.set(m.barcodeSku.toLowerCase(), target);
    if (m.asinBarcode) mapByMarketplaceSku.set(m.asinBarcode.toLowerCase(), target);
  }

  const stockBySku = new Map();
  const imageBySku = new Map();
  for (const v of variants) {
    const qty = v.inventories.reduce((acc, inv) => acc + Number(inv.availableStock || 0), 0);
    const img = v.imageUrl || v.imgfileurl || v.product?.imageUrl || v.product?.imgfileurl || null;
    if (v.variantSku) stockBySku.set(v.variantSku.toLowerCase(), qty);
    if (v.asin) stockBySku.set(v.asin.toLowerCase(), qty);
    if (v.myntraSku) stockBySku.set(v.myntraSku.toLowerCase(), qty);
    if (v.fsnCode) stockBySku.set(v.fsnCode.toLowerCase(), qty);
    if (img) {
      if (v.variantSku) imageBySku.set(v.variantSku.toLowerCase(), img);
      if (v.asin) imageBySku.set(v.asin.toLowerCase(), img);
      if (v.myntraSku) imageBySku.set(v.myntraSku.toLowerCase(), img);
      if (v.fsnCode) imageBySku.set(v.fsnCode.toLowerCase(), img);
    }
    if (v.product?.category) {
      if (v.variantSku) categoryByMarketplaceSku.set(v.variantSku.toLowerCase(), v.product.category);
      if (v.asin) categoryByMarketplaceSku.set(v.asin.toLowerCase(), v.product.category);
      if (v.myntraSku) categoryByMarketplaceSku.set(v.myntraSku.toLowerCase(), v.product.category);
      if (v.fsnCode) categoryByMarketplaceSku.set(v.fsnCode.toLowerCase(), v.product.category);
    }
    if (v.product?.masterSku) {
      if (v.variantSku && !mapByMarketplaceSku.has(v.variantSku.toLowerCase())) {
        mapByMarketplaceSku.set(v.variantSku.toLowerCase(), v.product.masterSku);
      }
      if (v.asin && !mapByMarketplaceSku.has(v.asin.toLowerCase())) {
        mapByMarketplaceSku.set(v.asin.toLowerCase(), v.product.masterSku);
      }
      if (v.myntraSku && !mapByMarketplaceSku.has(v.myntraSku.toLowerCase())) {
        mapByMarketplaceSku.set(v.myntraSku.toLowerCase(), v.product.masterSku);
      }
      if (v.fsnCode && !mapByMarketplaceSku.has(v.fsnCode.toLowerCase())) {
        mapByMarketplaceSku.set(v.fsnCode.toLowerCase(), v.product.masterSku);
      }
    }
  }

  return { mapByMarketplaceSku, stockBySku, imageBySku, categoryByMarketplaceSku };
}

async function getVmsMap(userId, trackingIds = []) {
  const cleanIds = Array.from(new Set(trackingIds.filter(Boolean)));
  if (cleanIds.length === 0) return new Map();

  const scans = await prisma.vMSScan.findMany({
    where: { userId, trackingId: { in: cleanIds } },
    include: { operator: { select: { operatorName: true, employeeCode: true } } },
    orderBy: { createdAt: "desc" },
  });

  const map = new Map();
  for (const s of scans) {
    if (!map.has(s.trackingId)) {
      map.set(s.trackingId, s);
    }
  }
  return map;
}

async function getMarketplaceAccounts(userId, code) {
  return prisma.marketplaceAccount.findMany({
    where: {
      userId,
      marketplace: { marketplaceCode: { contains: code, mode: "insensitive" } },
    },
    select: { id: true, sellerName: true, displayName: true, sellerCode: true },
    orderBy: { sellerName: "asc" },
  });
}

export const getAmazonReportRepo = async (userId, filters = {}) => {
  const {
    tab = "dispatch",
    search = "",
    status = "All",
    startDate = "",
    endDate = "",
    accountId = "All",
    page = 1,
    limit = 20,
  } = filters;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const dateRange = parseDateRange(startDate, endDate);
  const q = String(search || "").trim();

  const [accounts, { mapByMarketplaceSku, stockBySku, imageBySku, categoryByMarketplaceSku }] = await Promise.all([
    getMarketplaceAccounts(userId, "amazon"),
    getSkuLookup(userId),
  ]);

  if (tab === "sales") {
    const where = {
      userId,
      OR: [
        { salesChannel: { contains: "amazon", mode: "insensitive" } },
        { marketplaceAccount: { marketplace: { marketplaceCode: { contains: "amazon", mode: "insensitive" } } } },
      ],
    };
    if (accountId && accountId !== "All") where.marketplaceAccountId = accountId;
    if (dateRange) where.purchaseDate = dateRange;
    if (status && status !== "All") where.amazonOrderStatus = status;
    if (q) {
      where.AND = [
        {
          OR: [
            { orderNumber: { contains: q, mode: "insensitive" } },
            { channelOrderId: { contains: q, mode: "insensitive" } },
            { customerName: { contains: q, mode: "insensitive" } },
            { trackingId: { contains: q, mode: "insensitive" } },
          ],
        },
      ];
    }

    const [orders, total, agg] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: true,
          marketplaceAccount: { select: { sellerName: true, displayName: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.order.count({ where }),
      prisma.order.aggregate({
        where,
        _sum: { totalAmount: true, shippingAmount: true, discountAmount: true },
      }),
    ]);

    const rows = orders.map((o) => ({
      id: o.id,
      date: o.purchaseDate || o.createdAt,
      orderId: o.channelOrderId || o.orderNumber,
      seller: o.marketplaceAccount?.displayName || o.marketplaceAccount?.sellerName || "Amazon",
      channel: o.fulfillmentChannel || "MFN",
      isPrime: o.isPrime,
      isBusinessOrder: o.isBusinessOrder,
      itemsCount: o.items.reduce((s, it) => s + Number(it.quantity || 0), 0),
      grossAmount: Number(o.totalAmount || 0),
      shippingAmount: Number(o.shippingAmount || 0),
      discountAmount: Number(o.discountAmount || 0),
      netAmount: Number(o.totalAmount || 0) - Number(o.discountAmount || 0),
      status: o.amazonOrderStatus || o.status,
    }));

    return {
      accounts,
      kpis: {
        totalOrders: total,
        grossSales: Number(agg._sum.totalAmount || 0),
        shippingTotal: Number(agg._sum.shippingAmount || 0),
        netSales: Number(agg._sum.totalAmount || 0) - Number(agg._sum.discountAmount || 0),
      },
      rows,
      total,
      page: pageNum,
      limit: limitNum,
    };
  }

  // Dispatch, SKU, and VMS tabs come from AmazonOrder
  const where = { userId };
  if (dateRange) where.createdAt = dateRange;
  if (status && status !== "All" && tab !== "sku") {
    where.packingScanStatus = status.toUpperCase();
  }
  if (q) {
    where.OR = [
      { orderId: { contains: q, mode: "insensitive" } },
      { awb: { contains: q, mode: "insensitive" } },
      { asin: { contains: q, mode: "insensitive" } },
      { sellerSku: { contains: q, mode: "insensitive" } },
      { customer: { contains: q, mode: "insensitive" } },
    ];
  }

  if (tab === "sku") {
    const allOrders = await prisma.amazonOrder.findMany({
      where,
      select: {
        asin: true,
        sellerSku: true,
        customer: true,
        packingScanStatus: true,
        createdAt: true,
        batch: { select: { batchDate: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const inferCategory = (skuStr, asinStr) => {
      const fromDb =
        categoryByMarketplaceSku.get((skuStr || "").toLowerCase()) ||
        categoryByMarketplaceSku.get((asinStr || "").toLowerCase());
      if (fromDb) return fromDb;
      const parts = String(skuStr || "").split("-").filter(Boolean);
      if (parts.length >= 2 && (parts[0].toLowerCase() === "men" || parts[0].toLowerCase() === "wo")) {
        return `${parts[0]}-${parts[1]}`;
      }
      return parts[0] || "Other";
    };

    const grouped = new Map();
    const customerSet = new Set();
    let totalScanned = 0;

    for (const o of allOrders) {
      if (o.customer) customerSet.add(o.customer.trim().toLowerCase());
      const isScanned = o.packingScanStatus === "SCANNED" || o.packingScanStatus === "PACKED";
      if (isScanned) totalScanned += 1;

      const key = `${o.asin}__${o.sellerSku}`;
      if (!grouped.has(key)) {
        const mapped = mapByMarketplaceSku.get((o.sellerSku || "").toLowerCase()) || "";
        const stock = stockBySku.get((mapped || o.sellerSku || "").toLowerCase()) ?? null;
        const img =
          imageBySku.get((o.sellerSku || "").toLowerCase()) ||
          imageBySku.get((o.asin || "").toLowerCase()) ||
          null;
        const cat = inferCategory(o.sellerSku, o.asin);
        grouped.set(key, {
          id: key,
          asin: o.asin,
          sellerSku: o.sellerSku,
          masterSku: mapped || "-",
          category: cat,
          mapped: Boolean(mapped),
          imageUrl: img,
          ordersCount: 0,
          scannedCount: 0,
          pendingCount: 0,
          currentStock: stock,
        });
      }
      const entry = grouped.get(key);
      entry.ordersCount += 1;
      if (isScanned) {
        entry.scannedCount += 1;
      } else {
        entry.pendingCount += 1;
      }
    }

    const allRows = Array.from(grouped.values()).sort((a, b) => b.ordersCount - a.ordersCount);
    const total = allRows.length;
    const totalOrdersCount = allOrders.length;
    const rows = allRows.slice((pageNum - 1) * limitNum, pageNum * limitNum);

    // 1. Top 8 SKUs by orders
    const top8Skus = allRows.slice(0, 8).map((r) => ({
      sellerSku: r.sellerSku,
      asin: r.asin,
      masterSku: r.masterSku,
      category: r.category,
      ordersCount: r.ordersCount,
      scannedCount: r.scannedCount,
      pendingCount: r.pendingCount,
      sharePct: totalOrdersCount > 0 ? Math.round((r.ordersCount / totalOrdersCount) * 100) : 0,
    }));

    // 2. Order share by category (top 5 + Other)
    const catMap = new Map();
    for (const r of allRows) {
      const c = r.category || "Other";
      catMap.set(c, (catMap.get(c) || 0) + r.ordersCount);
    }
    const catSorted = Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]);
    const topCats = catSorted.slice(0, 4);
    const otherCatsTotal = catSorted.slice(4).reduce((s, [, cnt]) => s + cnt, 0);
    if (otherCatsTotal > 0) topCats.push(["Other", otherCatsTotal]);
    const categoryShare = topCats.map(([category, ordersCount]) => ({
      category,
      ordersCount,
      sharePct: totalOrdersCount > 0 ? Math.round((ordersCount / totalOrdersCount) * 100) : 0,
    }));

    // 3. Daily orders - Top 5 SKUs
    const top5SkuNames = allRows.slice(0, 5).map((r) => r.sellerSku);
    const dateBuckets = new Map();
    for (const o of allOrders) {
      const dt = o.batch?.batchDate || o.createdAt;
      const dayKey = new Date(dt).toISOString().slice(0, 10);
      if (!dateBuckets.has(dayKey)) dateBuckets.set(dayKey, new Map());
      if (top5SkuNames.includes(o.sellerSku)) {
        const m = dateBuckets.get(dayKey);
        m.set(o.sellerSku, (m.get(o.sellerSku) || 0) + 1);
      }
    }
    const sortedDates = Array.from(dateBuckets.keys()).sort();
    const dailyTop5 = {
      dates: sortedDates,
      series: top5SkuNames.map((skuName) => ({
        sellerSku: skuName,
        counts: sortedDates.map((d) => dateBuckets.get(d)?.get(skuName) || 0),
      })),
    };

    // 4. Rank Movers (recent half vs earlier half of orders)
    const mid = Math.floor(allOrders.length / 2);
    const rankMovers = [];
    if (mid > 0) {
      const countMap = (slice) => {
        const m = new Map();
        for (const o of slice) {
          m.set(o.sellerSku, (m.get(o.sellerSku) || 0) + 1);
        }
        return Array.from(m.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([skuName], idx) => [skuName, idx + 1]);
      };
      const prevRanks = new Map(countMap(allOrders.slice(0, mid)));
      const currRanks = new Map(countMap(allOrders.slice(mid)));
      for (const r of allRows.slice(0, 15)) {
        const curr = currRanks.get(r.sellerSku);
        const prev = prevRanks.get(r.sellerSku);
        if (curr && prev && curr !== prev) {
          rankMovers.push({
            sellerSku: r.sellerSku,
            subtitle: `${r.category} · ${r.ordersCount} orders`,
            currentRank: curr,
            prevRank: prev,
            rankDelta: prev - curr,
          });
        }
      }
      rankMovers.sort((a, b) => Math.abs(b.rankDelta) - Math.abs(a.rankDelta));
    }

    return {
      accounts,
      kpis: {
        totalOrders: totalOrdersCount,
        scannedOrders: totalScanned,
        uniqueCustomers: customerSet.size,
        topSku: allRows[0]?.sellerSku || "-",
        topSkuOrders: allRows[0]?.ordersCount || 0,
        activeSkus: total,
        unmappedSkus: allRows.filter((r) => !r.mapped).length,
      },
      analytics: {
        top8Skus,
        categoryShare,
        dailyTop5,
        rankMovers: rankMovers.slice(0, 7),
      },
      rows,
      total,
      page: pageNum,
      limit: limitNum,
    };
  }

  const [orders, total, scannedCount] = await Promise.all([
    prisma.amazonOrder.findMany({
      where,
      include: { batch: { select: { batchNumber: true, batchDate: true } } },
      orderBy: { createdAt: "desc" },
      skip: (pageNum - 1) * limitNum,
      take: limitNum,
    }),
    prisma.amazonOrder.count({ where }),
    prisma.amazonOrder.count({
      where: { ...where, packingScanStatus: { in: ["SCANNED", "PACKED"] } },
    }),
  ]);

  const skuList = Array.from(new Set(orders.map((o) => o.sellerSku).filter(Boolean)));
  const [vmsMap, skuCounts] = await Promise.all([
    getVmsMap(
      userId,
      orders.map((o) => o.awb)
    ),
    skuList.length > 0
      ? prisma.amazonOrder.groupBy({
          by: ["sellerSku", "packingScanStatus"],
          where: { userId, sellerSku: { in: skuList } },
          _count: { _all: true },
        })
      : [],
  ]);

  const skuStatsMap = new Map();
  for (const sc of skuCounts) {
    const key = sc.sellerSku;
    if (!skuStatsMap.has(key)) skuStatsMap.set(key, { total: 0, scanned: 0, pending: 0 });
    const st = skuStatsMap.get(key);
    st.total += sc._count._all;
    if (sc.packingScanStatus === "SCANNED" || sc.packingScanStatus === "PACKED") {
      st.scanned += sc._count._all;
    } else {
      st.pending += sc._count._all;
    }
  }

  const rows = orders.map((o) => {
    const scan = vmsMap.get(o.awb);
    const masterSku = mapByMarketplaceSku.get((o.sellerSku || "").toLowerCase()) || "â€”";
    const img =
      imageBySku.get((o.sellerSku || "").toLowerCase()) ||
      imageBySku.get((o.asin || "").toLowerCase()) ||
      null;
    const skuStats = skuStatsMap.get(o.sellerSku) || { total: 1, scanned: 0, pending: 1 };
    return {
      id: o.id,
      date: o.batch?.batchDate || o.createdAt,
      batchNo: o.batch?.batchNumber || "â€”",
      orderId: o.orderId,
      awb: o.awb,
      asin: o.asin,
      sellerSku: o.sellerSku,
      masterSku,
      imageUrl: img,
      skuTotal: skuStats.total,
      skuScanned: skuStats.scanned,
      skuPending: skuStats.pending,
      customer: o.customer,
      packStatus: o.packingScanStatus,
      vmsStatus: scan ? "Video Linked" : "Missing",
      videoUrl: scan?.videoUrl || null,
      operatorName: scan?.operator?.operatorName || "â€”",
      duration: scan?.duration || 0,
    };
  });

  const withVideoCount = rows.filter((r) => r.vmsStatus === "Video Linked").length;

  return {
    accounts,
    kpis: {
      totalOrders: total,
      scannedOrders: scannedCount,
      pendingOrders: Math.max(0, total - scannedCount),
      withVideoCount,
    },
    rows,
    total,
    page: pageNum,
    limit: limitNum,
  };
};

