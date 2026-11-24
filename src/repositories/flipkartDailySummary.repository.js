import prisma from "../config/prisma.js";

/**
 * Returns YYYY-MM-DD string in Asia/Kolkata (IST) timezone
 */
export const getIstDateString = (date = new Date()) => {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
};

/**
 * Legacy storage key prefix for backwards compatibility
 */
export const getLegacyFlipkartSummaryKey = (dateStr) => {
  return `flipkart_${dateStr}`;
};

/**
 * Get date range for matching literal IST createdAt in PostgreSQL
 */
export const getDateRangeForDay = (dateString) => {
  const parts = String(dateString).split("-").map(Number);
  if (parts.length === 3 && !parts.length === false && !parts.some(isNaN)) {
    const [year, month, day] = parts;
    const startUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    const endUtc = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    return { gte: startUtc, lte: endUtc };
  }
  const parsed = new Date(dateString);
  return {
    gte: new Date(new Date(parsed).setHours(0, 0, 0, 0)),
    lte: new Date(new Date(parsed).setHours(23, 59, 59, 999)),
  };
};

/**
 * Sync / upsert Flipkart daily summary for a specific user and date
 * into dedicated Flipkart_Dailly_Order_Summary table
 */
export const syncFlipkartDailySummaryForUserAndDate = async (userId, dateString) => {
  if (!userId || !dateString) return null;

  const dateRange = getDateRangeForDay(dateString);

  const [pendingCount, scannedCount] = await Promise.all([
    prisma.flipkartOrder.count({
      where: {
        userId,
        createdAt: dateRange,
        packingScanStatus: "PENDING",
      },
    }),
    prisma.flipkartOrder.count({
      where: {
        userId,
        createdAt: dateRange,
        packingScanStatus: "SCANNED",
      },
    }),
  ]);

  const totalCount = pendingCount + scannedCount;

  // If active raw orders exist in flipkartOrder, upsert into Flipkart_Dailly_Order_Summary
  if (totalCount > 0) {
    return prisma.flipkartDailyOrderSummary.upsert({
      where: {
        userId_date: {
          userId,
          date: dateString,
        },
      },
      update: {
        totalOrders: totalCount,
        scannedOrders: scannedCount,
        pendingOrders: pendingCount,
      },
      create: {
        userId,
        date: dateString,
        totalOrders: totalCount,
        scannedOrders: scannedCount,
        pendingOrders: pendingCount,
      },
    });
  }

  // Check if already exists in Flipkart_Dailly_Order_Summary
  let existing = await prisma.flipkartDailyOrderSummary.findUnique({
    where: {
      userId_date: {
        userId,
        date: dateString,
      },
    },
  });

  if (existing) return existing;

  // Seamless legacy migration: check if legacy amazon_daily_order_summaries had flipkart_ key
  const legacyKey = getLegacyFlipkartSummaryKey(dateString);
  const legacySummary = await prisma.amazonDailyOrderSummary.findUnique({
    where: {
      userId_date: {
        userId,
        date: legacyKey,
      },
    },
  });

  if (legacySummary) {
    // Preserve legacy counts into dedicated Flipkart_Dailly_Order_Summary
    return prisma.flipkartDailyOrderSummary.upsert({
      where: {
        userId_date: {
          userId,
          date: dateString,
        },
      },
      update: {
        totalOrders: legacySummary.totalOrders,
        scannedOrders: legacySummary.scannedOrders,
        pendingOrders: legacySummary.pendingOrders,
      },
      create: {
        userId,
        date: dateString,
        totalOrders: legacySummary.totalOrders,
        scannedOrders: legacySummary.scannedOrders,
        pendingOrders: legacySummary.pendingOrders,
      },
    });
  }

  return null;
};

/**
 * Get daily summary for Flipkart for a user and date.
 * If date is today, actively syncs live orders first.
 * If summary exists in DB (even if older than 7 days), returns it.
 */
export const getFlipkartDailySummary = async (userId, dateString) => {
  const targetDate = dateString || getIstDateString();
  const todayStr = getIstDateString();

  if (targetDate === todayStr) {
    await syncFlipkartDailySummaryForUserAndDate(userId, targetDate);
  }

  let summary = await prisma.flipkartDailyOrderSummary.findUnique({
    where: {
      userId_date: {
        userId,
        date: targetDate,
      },
    },
  });

  if (!summary) {
    summary = await syncFlipkartDailySummaryForUserAndDate(userId, targetDate);
  }

  if (summary) {
    return {
      date: targetDate,
      totalOrders: summary.totalOrders,
      scannedOrders: summary.scannedOrders,
      pendingOrders: summary.pendingOrders,
      isLive: targetDate === todayStr,
      isPermanent: targetDate !== todayStr,
    };
  }

  return {
    date: targetDate,
    totalOrders: 0,
    scannedOrders: 0,
    pendingOrders: 0,
    isLive: targetDate === todayStr,
    isPermanent: targetDate !== todayStr,
  };
};

/**
 * Get all-time summary for Flipkart
 */
export const getFlipkartAllTimeSummary = async (userId) => {
  const todayStr = getIstDateString();
  await syncFlipkartDailySummaryForUserAndDate(userId, todayStr);

  const agg = await prisma.flipkartDailyOrderSummary.aggregate({
    where: {
      userId,
    },
    _sum: {
      totalOrders: true,
      scannedOrders: true,
      pendingOrders: true,
    },
  });

  return {
    date: null,
    totalOrders: agg._sum.totalOrders || 0,
    scannedOrders: agg._sum.scannedOrders || 0,
    pendingOrders: agg._sum.pendingOrders || 0,
    isLive: false,
    isPermanent: true,
  };
};

/**
 * Lock End of Day (EOD) summaries for Flipkart across all users
 */
export const lockFlipkartEodSummaries = async (targetDateStr = null) => {
  const distinctUsers = await prisma.flipkartOrder.findMany({
    select: { userId: true },
    distinct: ["userId"],
  });

  const locked = [];
  for (const { userId } of distinctUsers) {
    if (targetDateStr) {
      const summary = await syncFlipkartDailySummaryForUserAndDate(userId, targetDateStr);
      if (summary) {
        locked.push({ userId, summary });
      }
    } else {
      // Snapshot all active dates in FlipkartOrder before any cleanup
      const orders = await prisma.flipkartOrder.findMany({
        where: { userId },
        select: { createdAt: true, packingScanStatus: true },
      });

      const dateMap = new Map();
      for (const ord of orders) {
        const dateStr = getIstDateString(ord.createdAt);
        if (!dateMap.has(dateStr)) {
          dateMap.set(dateStr, { total: 0, scanned: 0, pending: 0 });
        }
        const item = dateMap.get(dateStr);
        item.total += 1;
        if (ord.packingScanStatus === "SCANNED") {
          item.scanned += 1;
        } else {
          item.pending += 1;
        }
      }

      for (const [dateStr, counts] of dateMap.entries()) {
        const summary = await prisma.flipkartDailyOrderSummary.upsert({
          where: {
            userId_date: {
              userId,
              date: dateStr,
            },
          },
          update: {
            totalOrders: counts.total,
            scannedOrders: counts.scanned,
            pendingOrders: counts.pending,
          },
          create: {
            userId,
            date: dateStr,
            totalOrders: counts.total,
            scannedOrders: counts.scanned,
            pendingOrders: counts.pending,
          },
        });
        locked.push({ userId, summary });
      }
    }
  }

  return { lockedCount: locked.length, date: targetDateStr || "all-active-dates" };
};
