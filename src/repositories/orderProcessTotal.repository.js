import prisma from "../config/prisma.js";
import {
  getDailySummary as getAmazonDailySummary,
  getAllTimeSummary as getAmazonAllTimeSummary,
  syncDailySummaryForUserAndDate as syncAmazonDailySummary,
  lockEodSummaries as lockAmazonEodSummaries,
  getIstDateString,
  getDateRangeForDay,
} from "./amazonDailySummary.repository.js";
import {
  getFlipkartDailySummary,
  getFlipkartAllTimeSummary,
  syncFlipkartDailySummaryForUserAndDate as syncFlipkartDailySummary,
  lockFlipkartEodSummaries,
} from "./flipkartDailySummary.repository.js";

/**
 * Normalizes marketplace channel string to standard uppercase code
 */
export const normalizeMarketplace = (channel = "all") => {
  const c = String(channel || "all").toUpperCase().trim();
  if (c === "AMAZON") return "AMAZON";
  if (c === "FLIPKART") return "FLIPKART";
  if (c === "MYNTRA") return "MYNTRA";
  return "ALL";
};

/**
 * Sync multi-channel order counts into OrderProcess_Total_Orders
 * Upserts rows for "AMAZON", "FLIPKART", and "ALL" for the given date.
 */
export const syncOrderProcessTotal = async (userId, dateString) => {
  if (!userId || !dateString) return null;

  const dateRange = getDateRangeForDay(dateString);

  // 1. Ensure channel-specific daily summaries and active batches are retrieved
  const [amazonSummary, flipkartSummary, amzBatches, fkBatches] = await Promise.all([
    getAmazonDailySummary(userId, dateString),
    getFlipkartDailySummary(userId, dateString),
    prisma.amazonProcessBatch.findMany({
      where: { userId, createdAt: dateRange },
      select: {
        totalOrders: true,
        amazonOrders: { select: { packingScanStatus: true } },
      },
    }),
    prisma.flipkartProcessBatch.findMany({
      where: { userId, createdAt: dateRange },
      select: {
        totalOrders: true,
        flipkartOrders: { select: { packingScanStatus: true } },
      },
    }),
  ]);

  let batchAmzTotal = 0;
  let batchAmzScanned = 0;
  let batchAmzPending = 0;
  for (const b of amzBatches) {
    const s = b.amazonOrders.filter((o) => o.packingScanStatus === "SCANNED").length;
    const p = b.amazonOrders.filter((o) => o.packingScanStatus === "PENDING").length;
    const t = b.totalOrders > 0 ? b.totalOrders : s + p;
    batchAmzTotal += t;
    batchAmzScanned += s;
    batchAmzPending += p;
  }

  let batchFkTotal = 0;
  let batchFkScanned = 0;
  let batchFkPending = 0;
  for (const b of fkBatches) {
    const s = b.flipkartOrders.filter((o) => o.packingScanStatus === "SCANNED").length;
    const p = b.flipkartOrders.filter((o) => o.packingScanStatus === "PENDING").length;
    const t = b.totalOrders > 0 ? b.totalOrders : s + p;
    batchFkTotal += t;
    batchFkScanned += s;
    batchFkPending += p;
  }

  const amzScanned = Math.max(amazonSummary?.scannedOrders || 0, batchAmzScanned);
  const amzPending = Math.max(amazonSummary?.pendingOrders || 0, batchAmzPending);
  const amzTotal = Math.max(amazonSummary?.totalOrders || 0, batchAmzTotal, amzScanned + amzPending);

  const fkScanned = Math.max(flipkartSummary?.scannedOrders || 0, batchFkScanned);
  const fkPending = Math.max(flipkartSummary?.pendingOrders || 0, batchFkPending);
  const fkTotal = Math.max(flipkartSummary?.totalOrders || 0, batchFkTotal, fkScanned + fkPending);

  const combinedTotal = amzTotal + fkTotal;
  const combinedScanned = amzScanned + fkScanned;
  const combinedPending = amzPending + fkPending;

  // 2. Persist Amazon ledger entry
  await prisma.orderProcessTotalOrders.upsert({
    where: {
      userId_date_marketplace: {
        userId,
        date: dateString,
        marketplace: "AMAZON",
      },
    },
    update: {
      totalOrders: amzTotal,
      scannedOrders: amzScanned,
      pendingOrders: amzPending,
    },
    create: {
      userId,
      date: dateString,
      marketplace: "AMAZON",
      totalOrders: amzTotal,
      scannedOrders: amzScanned,
      pendingOrders: amzPending,
    },
  });

  // 3. Persist Flipkart ledger entry
  await prisma.orderProcessTotalOrders.upsert({
    where: {
      userId_date_marketplace: {
        userId,
        date: dateString,
        marketplace: "FLIPKART",
      },
    },
    update: {
      totalOrders: fkTotal,
      scannedOrders: fkScanned,
      pendingOrders: fkPending,
    },
    create: {
      userId,
      date: dateString,
      marketplace: "FLIPKART",
      totalOrders: fkTotal,
      scannedOrders: fkScanned,
      pendingOrders: fkPending,
    },
  });

  // 4. Persist Unified "ALL" ledger entry
  const allRecord = await prisma.orderProcessTotalOrders.upsert({
    where: {
      userId_date_marketplace: {
        userId,
        date: dateString,
        marketplace: "ALL",
      },
    },
    update: {
      totalOrders: combinedTotal,
      scannedOrders: combinedScanned,
      pendingOrders: combinedPending,
    },
    create: {
      userId,
      date: dateString,
      marketplace: "ALL",
      totalOrders: combinedTotal,
      scannedOrders: combinedScanned,
      pendingOrders: combinedPending,
    },
  });

  return {
    date: dateString,
    marketplace: "ALL",
    totalOrders: allRecord.totalOrders,
    scannedOrders: allRecord.scannedOrders,
    pendingOrders: allRecord.pendingOrders,
    breakdown: {
      amazon: {
        total: amzTotal,
        scanned: amzScanned,
        pending: amzPending,
      },
      flipkart: {
        total: fkTotal,
        scanned: fkScanned,
        pending: fkPending,
      },
    },
    isLive: Boolean(amazonSummary?.isLive || flipkartSummary?.isLive),
    isPermanent: Boolean(amazonSummary?.isPermanent && flipkartSummary?.isPermanent),
  };
};

/**
 * Get unified summary for user, date and channel.
 */
export const getOrderProcessTotal = async (userId, dateString, channel = "all") => {
  const targetDate = dateString || getIstDateString();
  const todayStr = getIstDateString();
  const marketplace = normalizeMarketplace(channel);

  // If querying today, run live synchronization first
  if (targetDate === todayStr) {
    await syncOrderProcessTotal(userId, targetDate);
  }

  // If date provided, fetch from OrderProcess_Total_Orders
  let record = await prisma.orderProcessTotalOrders.findUnique({
    where: {
      userId_date_marketplace: {
        userId,
        date: targetDate,
        marketplace,
      },
    },
  });

  // If not found yet, perform on-the-fly sync
  if (!record) {
    const synced = await syncOrderProcessTotal(userId, targetDate);
    if (marketplace === "ALL") return synced;
    record = await prisma.orderProcessTotalOrders.findUnique({
      where: {
        userId_date_marketplace: {
          userId,
          date: targetDate,
          marketplace,
        },
      },
    });
  }

  // Fetch individual channel breakdowns for rich response
  const [amzSum, fkSum] = await Promise.all([
    getAmazonDailySummary(userId, targetDate),
    getFlipkartDailySummary(userId, targetDate),
  ]);

  const amzDayTotal = Math.max(amzSum?.totalOrders || 0, amzSum?.scannedOrders || 0);
  const fkDayTotal = Math.max(fkSum?.totalOrders || 0, fkSum?.scannedOrders || 0);

  let dayTotal = 0;
  let scannedOrders = 0;
  let pendingOrders = 0;
  let allTotalOrders = 0;

  if (marketplace === "AMAZON") {
    scannedOrders = record?.scannedOrders || amzSum?.scannedOrders || 0;
    pendingOrders = record?.pendingOrders || amzSum?.pendingOrders || 0;
    dayTotal = Math.max(record?.totalOrders || 0, amzDayTotal, scannedOrders + pendingOrders);
    const [amzCount, amzBatchSum, amzDaily] = await Promise.all([
      prisma.amazonOrder.count({ where: { userId } }),
      prisma.amazonProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      getAmazonAllTimeSummary(userId),
    ]);
    allTotalOrders = Math.max(
      amzCount,
      amzBatchSum._sum.totalOrders || 0,
      amzDaily.totalOrders || 0,
      dayTotal
    );
  } else if (marketplace === "FLIPKART") {
    scannedOrders = record?.scannedOrders || fkSum?.scannedOrders || 0;
    pendingOrders = record?.pendingOrders || fkSum?.pendingOrders || 0;
    dayTotal = Math.max(record?.totalOrders || 0, fkDayTotal, scannedOrders + pendingOrders);
    const [fkCount, fkBatchSum, fkDaily] = await Promise.all([
      prisma.flipkartOrder.count({ where: { userId } }),
      prisma.flipkartProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      getFlipkartAllTimeSummary(userId),
    ]);
    allTotalOrders = Math.max(
      fkCount,
      fkBatchSum._sum.totalOrders || 0,
      fkDaily.totalOrders || 0,
      dayTotal
    );
  } else {
    // "ALL"
    scannedOrders = record?.scannedOrders || ((amzSum?.scannedOrders || 0) + (fkSum?.scannedOrders || 0));
    pendingOrders = record?.pendingOrders || ((amzSum?.pendingOrders || 0) + (fkSum?.pendingOrders || 0));
    dayTotal = Math.max(record?.totalOrders || 0, amzDayTotal + fkDayTotal, scannedOrders + pendingOrders);
    const [amzCount, fkCount, amzBatchSum, fkBatchSum, amzDaily, fkDaily] = await Promise.all([
      prisma.amazonOrder.count({ where: { userId } }),
      prisma.flipkartOrder.count({ where: { userId } }),
      prisma.amazonProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      prisma.flipkartProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      getAmazonAllTimeSummary(userId),
      getFlipkartAllTimeSummary(userId),
    ]);
    const amzTotalAll = Math.max(amzCount, amzBatchSum._sum.totalOrders || 0, amzDaily.totalOrders || 0);
    const fkTotalAll = Math.max(fkCount, fkBatchSum._sum.totalOrders || 0, fkDaily.totalOrders || 0);
    allTotalOrders = Math.max(amzTotalAll + fkTotalAll, dayTotal);
  }

  return {
    date: targetDate,
    channel: channel.toLowerCase(),
    totalOrders: allTotalOrders,
    todayOrders: dayTotal,
    scannedOrders,
    pendingOrders,
    breakdown: {
      amazon: {
        total: amzDayTotal,
        scanned: amzSum?.scannedOrders || 0,
        pending: amzSum?.pendingOrders || 0,
      },
      flipkart: {
        total: fkDayTotal,
        scanned: fkSum?.scannedOrders || 0,
        pending: fkSum?.pendingOrders || 0,
      },
    },
    isLive: targetDate === todayStr,
    isPermanent: targetDate !== todayStr,
  };
};

/**
 * Get all-time multi-channel summary
 */
export const getOrderProcessAllTimeTotal = async (userId, channel = "all") => {
  const todayStr = getIstDateString();
  await syncOrderProcessTotal(userId, todayStr);

  const marketplace = normalizeMarketplace(channel);

  if (marketplace === "AMAZON") {
    const [amzCount, amzBatchSum, amzDaily] = await Promise.all([
      prisma.amazonOrder.count({ where: { userId } }),
      prisma.amazonProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      getAmazonAllTimeSummary(userId),
    ]);
    const totalOrders = Math.max(amzCount, amzBatchSum._sum.totalOrders || 0, amzDaily.totalOrders || 0);
    return {
      date: null,
      channel: "amazon",
      totalOrders,
      todayOrders: amzDaily.totalOrders || 0,
      scannedOrders: amzDaily.scannedOrders || 0,
      pendingOrders: amzDaily.pendingOrders || 0,
      breakdown: {
        amazon: { total: amzDaily.totalOrders || 0, scanned: amzDaily.scannedOrders || 0, pending: amzDaily.pendingOrders || 0 },
        flipkart: { total: 0, scanned: 0, pending: 0 },
      },
      isLive: false,
      isPermanent: true,
    };
  }

  if (marketplace === "FLIPKART") {
    const [fkCount, fkBatchSum, fkDaily] = await Promise.all([
      prisma.flipkartOrder.count({ where: { userId } }),
      prisma.flipkartProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
      getFlipkartAllTimeSummary(userId),
    ]);
    const totalOrders = Math.max(fkCount, fkBatchSum._sum.totalOrders || 0, fkDaily.totalOrders || 0);
    return {
      date: null,
      channel: "flipkart",
      totalOrders,
      todayOrders: fkDaily.totalOrders || 0,
      scannedOrders: fkDaily.scannedOrders || 0,
      pendingOrders: fkDaily.pendingOrders || 0,
      breakdown: {
        amazon: { total: 0, scanned: 0, pending: 0 },
        flipkart: { total: fkDaily.totalOrders || 0, scanned: fkDaily.scannedOrders || 0, pending: fkDaily.pendingOrders || 0 },
      },
      isLive: false,
      isPermanent: true,
    };
  }

  // "ALL"
  const [amzCount, fkCount, amzBatchSum, fkBatchSum, amzDaily, fkDaily] = await Promise.all([
    prisma.amazonOrder.count({ where: { userId } }),
    prisma.flipkartOrder.count({ where: { userId } }),
    prisma.amazonProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
    prisma.flipkartProcessBatch.aggregate({ where: { userId }, _sum: { totalOrders: true } }),
    getAmazonAllTimeSummary(userId),
    getFlipkartAllTimeSummary(userId),
  ]);
  const amzTotalAll = Math.max(amzCount, amzBatchSum._sum.totalOrders || 0, amzDaily.totalOrders || 0);
  const fkTotalAll = Math.max(fkCount, fkBatchSum._sum.totalOrders || 0, fkDaily.totalOrders || 0);
  const totalOrders = amzTotalAll + fkTotalAll;
  const scannedOrders = (amzDaily.scannedOrders || 0) + (fkDaily.scannedOrders || 0);
  const pendingOrders = (amzDaily.pendingOrders || 0) + (fkDaily.pendingOrders || 0);

  return {
    date: null,
    channel: "all",
    totalOrders,
    todayOrders: (amzDaily.totalOrders || 0) + (fkDaily.totalOrders || 0),
    scannedOrders,
    pendingOrders,
    breakdown: {
      amazon: { total: amzDaily.totalOrders || 0, scanned: amzDaily.scannedOrders || 0, pending: amzDaily.pendingOrders || 0 },
      flipkart: { total: fkDaily.totalOrders || 0, scanned: fkDaily.scannedOrders || 0, pending: fkDaily.pendingOrders || 0 },
    },
    isLive: false,
    isPermanent: true,
  };
};

/**
 * End-of-Day snapshot locking for OrderProcess_Total_Orders
 * Locks Amazon, Flipkart, and unified ledger permanently into database.
 */
export const lockOrderProcessEodSummaries = async (targetDateStr = null) => {
  const targetDate = targetDateStr || getIstDateString();

  // 1. Lock channel-specific summaries first
  await Promise.all([
    lockAmazonEodSummaries(targetDate),
    lockFlipkartEodSummaries(targetDate),
  ]);

  // 2. Discover distinct users across both marketplaces
  const [amzUsers, fkUsers] = await Promise.all([
    prisma.amazonOrder.findMany({ select: { userId: true }, distinct: ["userId"] }),
    prisma.flipkartOrder.findMany({ select: { userId: true }, distinct: ["userId"] }),
  ]);

  const userIds = Array.from(new Set([...amzUsers.map((u) => u.userId), ...fkUsers.map((u) => u.userId)]));

  const lockedResults = [];
  for (const userId of userIds) {
    const locked = await syncOrderProcessTotal(userId, targetDate);
    if (locked) lockedResults.push({ userId, locked });
  }

  return { lockedCount: lockedResults.length, date: targetDate };
};

/**
 * Fetch detailed dashboard analytics for:
 * 1. Batch-wise progress
 * 2. Hourly packing velocity
 * 3. Top 5 dispatched SKUs
 */
export const getOrderProcessDashboardAnalytics = async (userId, dateString, channel = "all") => {
  const targetDate = dateString || getIstDateString();
  const dateRange = getDateRangeForDay(targetDate);
  const normalizedChannel = String(channel || "all").toLowerCase().trim();

  // 1. Batch-Wise Progress
  let amazonBatches = [];
  let flipkartBatches = [];

  if (normalizedChannel === "all" || normalizedChannel === "amazon") {
    const rawAmzBatches = await prisma.amazonProcessBatch.findMany({
      where: {
        userId,
        createdAt: dateRange,
      },
      select: {
        id: true,
        batchNumber: true,
        totalOrders: true,
        createdAt: true,
        amazonOrders: {
          select: {
            packingScanStatus: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 12,
    });

    amazonBatches = rawAmzBatches.map((b) => {
      const scanned = b.amazonOrders.filter((o) => o.packingScanStatus === "SCANNED").length;
      const pending = b.amazonOrders.filter((o) => o.packingScanStatus === "PENDING").length;
      const total = b.totalOrders > 0 ? b.totalOrders : (scanned + pending);
      const percentage = total > 0 ? Math.min(100, Math.round((scanned / total) * 100)) : 0;
      return {
        id: b.id,
        batchNumber: b.batchNumber || `Batch ${b.id.slice(-6)}`,
        channel: "amazon",
        total,
        scanned,
        pending,
        percentage,
        createdAt: b.createdAt,
      };
    });
  }

  if (normalizedChannel === "all" || normalizedChannel === "flipkart") {
    const rawFkBatches = await prisma.flipkartProcessBatch.findMany({
      where: {
        userId,
        createdAt: dateRange,
      },
      select: {
        id: true,
        batchNumber: true,
        totalOrders: true,
        createdAt: true,
        flipkartOrders: {
          select: {
            packingScanStatus: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 12,
    });

    flipkartBatches = rawFkBatches.map((b) => {
      const scanned = b.flipkartOrders.filter((o) => o.packingScanStatus === "SCANNED").length;
      const pending = b.flipkartOrders.filter((o) => o.packingScanStatus === "PENDING").length;
      const total = b.totalOrders > 0 ? b.totalOrders : (scanned + pending);
      const percentage = total > 0 ? Math.min(100, Math.round((scanned / total) * 100)) : 0;
      return {
        id: b.id,
        batchNumber: b.batchNumber || `Batch ${b.id.slice(-6)}`,
        channel: "flipkart",
        total,
        scanned,
        pending,
        percentage,
        createdAt: b.createdAt,
      };
    });
  }

  const allBatches = [...amazonBatches, ...flipkartBatches].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  ).slice(0, 12);

  // 2. Hourly Packing Velocity in Indian Standard Time (Asia/Kolkata)
  const hourlyMap = new Map();

  const processOrderHour = (orderDate, sourceChannel) => {
    try {
      const d = new Date(orderDate);
      const hourNum = Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "numeric",
          hour12: false,
        }).format(d)
      );

      const period = hourNum >= 12 ? "PM" : "AM";
      const displayHour12 = hourNum === 0 ? 12 : hourNum > 12 ? hourNum - 12 : hourNum;
      const hourPadded = String(displayHour12).padStart(2, "0");
      const hourBlock = `${hourPadded}:00 ${period}`;
      const hourShort = `${displayHour12} ${period}`;
      const nextHourNum = (hourNum + 1) % 24;
      const nextPeriod = nextHourNum >= 12 ? "PM" : "AM";
      const nextDisplay12 = nextHourNum === 0 ? 12 : nextHourNum > 12 ? nextHourNum - 12 : nextHourNum;
      const timeRange = `${hourBlock} – ${String(nextDisplay12).padStart(2, "0")}:00 ${nextPeriod} IST`;

      if (!hourlyMap.has(hourNum)) {
        hourlyMap.set(hourNum, {
          hourNum,
          hour: hourBlock,
          hourShort,
          timeRange,
          total: 0,
          amazon: 0,
          flipkart: 0,
        });
      }
      const entry = hourlyMap.get(hourNum);
      entry.total += 1;
      if (sourceChannel === "amazon") entry.amazon += 1;
      if (sourceChannel === "flipkart") entry.flipkart += 1;
    } catch (e) {
      // ignore date format fallback
    }
  };

  const [scannedAmazonOrders, scannedFlipkartOrders] = await Promise.all([
    (normalizedChannel === "all" || normalizedChannel === "amazon")
      ? prisma.amazonOrder.findMany({
        where: {
          userId,
          packingScanStatus: "SCANNED",
          updatedAt: dateRange,
        },
        select: { updatedAt: true },
      })
      : Promise.resolve([]),
    (normalizedChannel === "all" || normalizedChannel === "flipkart")
      ? prisma.flipkartOrder.findMany({
        where: {
          userId,
          packingScanStatus: "SCANNED",
          updatedAt: dateRange,
        },
        select: { updatedAt: true },
      })
      : Promise.resolve([]),
  ]);

  scannedAmazonOrders.forEach((o) => processOrderHour(o.updatedAt, "amazon"));
  scannedFlipkartOrders.forEach((o) => processOrderHour(o.updatedAt, "flipkart"));

  const hourlyVelocity = Array.from(hourlyMap.values()).sort((a, b) =>
    a.hourNum - b.hourNum
  );

  // 3. Top 5 Dispatched SKUs
  const skuCountMap = new Map();

  const [amazonSkuGroups, flipkartSkuGroups] = await Promise.all([
    (normalizedChannel === "all" || normalizedChannel === "amazon")
      ? prisma.amazonOrder.groupBy({
        by: ["sellerSku"],
        where: {
          userId,
          packingScanStatus: "SCANNED",
          updatedAt: dateRange,
        },
        _count: { sellerSku: true },
      })
      : Promise.resolve([]),
    (normalizedChannel === "all" || normalizedChannel === "flipkart")
      ? prisma.flipkartOrder.groupBy({
        by: ["sku"],
        where: {
          userId,
          packingScanStatus: "SCANNED",
          updatedAt: dateRange,
        },
        _count: { sku: true },
      })
      : Promise.resolve([]),
  ]);

  for (const item of amazonSkuGroups) {
    const sku = item.sellerSku || "UNKNOWN-SKU";
    const count = item._count?.sellerSku || 0;
    if (!skuCountMap.has(sku)) {
      skuCountMap.set(sku, { sku, count: 0, amazon: 0, flipkart: 0, channel: "amazon" });
    }
    const entry = skuCountMap.get(sku);
    entry.count += count;
    entry.amazon += count;
  }

  for (const item of flipkartSkuGroups) {
    const sku = item.sku || "UNKNOWN-SKU";
    const count = item._count?.sku || 0;
    if (!skuCountMap.has(sku)) {
      skuCountMap.set(sku, { sku, count: 0, amazon: 0, flipkart: 0, channel: "flipkart" });
    }
    const entry = skuCountMap.get(sku);
    entry.count += count;
    entry.flipkart += count;
    if (entry.amazon > 0) {
      entry.channel = "all";
    }
  }

  const topSkus = Array.from(skuCountMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    date: targetDate,
    channel: normalizedChannel,
    batches: allBatches,
    hourlyVelocity,
    topSkus,
  };
};
