import prisma from "../config/prisma.js";

const AD_KEYWORDS = ["advertisement", "advert", "pla", "sponsored", "promotion", "ads"];

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function parseDateRange(startDate, endDate) {
  const range = {};
  if (startDate) {
    const raw = String(startDate).trim();
    const ddMmYyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    const d = ddMmYyyy
      ? new Date(`${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}T00:00:00.000Z`)
      : new Date(`${raw}T00:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) range.gte = d;
  }
  if (endDate) {
    const raw = String(endDate).trim();
    const ddMmYyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    const d = ddMmYyyy
      ? new Date(`${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}T23:59:59.999Z`)
      : new Date(`${raw}T23:59:59.999Z`);
    if (!Number.isNaN(d.getTime())) {
      d.setUTCHours(23, 59, 59, 999);
      range.lte = d;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
}

function getMonthKeyAndLabel(dateVal) {
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getUTCFullYear();
  const monthIdx = d.getUTCMonth();
  const monthNum = String(monthIdx + 1).padStart(2, "0");
  return {
    monthKey: `${year}-${monthNum}`,
    monthYear: `${MONTH_NAMES[monthIdx]}-${year}`,
  };
}

function textMatchesAdKeywords(text) {
  const lower = String(text || "").toLowerCase();
  if (!lower) return false;
  return AD_KEYWORDS.some((kw) => {
    if (kw === "ads" || kw === "pla") {
      return new RegExp(`\\b${kw}\\b`, "i").test(lower);
    }
    return lower.includes(kw);
  });
}

function textMatchesStoreOrMarketplace(text, storeName, marketplaceName) {
  const lower = String(text || "").toLowerCase();
  if (!lower) return false;
  const storeLower = String(storeName || "").trim().toLowerCase();
  const mpLower = String(marketplaceName || "").trim().toLowerCase();
  if (storeLower && lower.includes(storeLower)) return true;
  if (mpLower && lower.includes(mpLower)) return true;
  return false;
}

export function buildPlaAnalysisRows({
  adEvents = [],
  unitEvents = [],
  page = 1,
  limit = 10,
} = {}) {
  const monthMap = new Map();

  const ensureBucket = (dateVal) => {
    const info = getMonthKeyAndLabel(dateVal);
    if (!info) return null;
    if (!monthMap.has(info.monthKey)) {
      monthMap.set(info.monthKey, {
        monthKey: info.monthKey,
        monthYear: info.monthYear,
        advertisement: 0,
        unitsSold: 0,
        costPerUnit: 0,
      });
    }
    return monthMap.get(info.monthKey);
  };

  for (const ev of adEvents) {
    const bucket = ensureBucket(ev.date);
    if (!bucket) continue;
    bucket.advertisement += Number(ev.amount || 0);
  }

  for (const ev of unitEvents) {
    const bucket = ensureBucket(ev.date);
    if (!bucket) continue;
    bucket.unitsSold += Number(ev.units || 0);
  }

  const allRows = Array.from(monthMap.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((r) => {
      const advertisement = Math.round(r.advertisement * 100) / 100;
      const unitsSold = Math.round(r.unitsSold);
      const costPerUnit =
        unitsSold > 0 ? Math.round((advertisement / unitsSold) * 100) / 100 : 0;
      return {
        monthKey: r.monthKey,
        monthYear: r.monthYear,
        advertisement,
        unitsSold,
        costPerUnit,
      };
    });

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const total = allRows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const offset = (safePage - 1) * safeLimit;
  const rows = allRows.slice(offset, offset + safeLimit);

  const totalAdvertisement =
    Math.round(allRows.reduce((sum, r) => sum + r.advertisement, 0) * 100) / 100;
  const totalUnitsSold = allRows.reduce((sum, r) => sum + r.unitsSold, 0);
  const avgCostPerUnit =
    totalUnitsSold > 0
      ? Math.round((totalAdvertisement / totalUnitsSold) * 100) / 100
      : 0;

  return {
    rows,
    allRows,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages,
    summary: {
      totalAdvertisement,
      totalUnitsSold,
      avgCostPerUnit,
    },
  };
}

export const getPlaAnalysisReportRepo = async (userId, filters = {}) => {
  const {
    marketplace = "",
    webstore = "",
    startDate = "",
    endDate = "",
    page = 1,
    limit = 10,
  } = filters;

  const webstores = await prisma.webstore.findMany({
    where: { userId, isActive: true },
    select: { id: true, marketplaceName: true, storeName: true },
    orderBy: [{ marketplaceName: "asc" }, { storeName: "asc" }],
  });

  const marketplaceSet = new Map();
  for (const ws of webstores) {
    const name = ws?.marketplaceName?.trim();
    if (name && !marketplaceSet.has(name.toLowerCase())) {
      marketplaceSet.set(name.toLowerCase(), name);
    }
  }
  const marketplaces = Array.from(marketplaceSet.values());

  const selectedWebstoreName = String(webstore || "").trim();
  const selectedMarketplaceName = String(marketplace || "").trim();

  if (!selectedWebstoreName) {
    return {
      filterOptions: {
        marketplaces,
        webstores,
      },
      rows: [],
      allRows: [],
      total: 0,
      page: 1,
      limit: Math.min(200, Math.max(1, Number(limit) || 10)),
      totalPages: 1,
      summary: {
        totalAdvertisement: 0,
        totalUnitsSold: 0,
        avgCostPerUnit: 0,
      },
    };
  }

  const matchedWebstore =
    webstores.find(
      (ws) => ws.storeName.toLowerCase() === selectedWebstoreName.toLowerCase()
    ) || null;
  const effectiveMarketplace =
    matchedWebstore?.marketplaceName || selectedMarketplaceName;

  const dateRange = parseDateRange(startDate, endDate);
  const dateFilter = dateRange ? { ...dateRange } : undefined;

  const [salesInvoices, orders, bankVouchers, cashVouchers, journalVouchers, purchaseInvoices] =
    await Promise.all([
      prisma.salesInvoice.findMany({
        where: {
          userId,
          ...(dateFilter ? { invoiceDate: dateFilter } : {}),
        },
        select: {
          invoiceDate: true,
          totalQuantity: true,
          billingPartyName: true,
          consigneeName: true,
          companyName: true,
          remarks: true,
        },
      }),
      prisma.order.findMany({
        where: {
          userId,
          status: { not: "CANCELLED" },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        select: {
          createdAt: true,
          purchaseDate: true,
          salesChannel: true,
          marketplaceAccount: {
            select: {
              displayName: true,
              sellerCode: true,
              marketplace: { select: { marketplaceName: true } },
            },
          },
          items: { select: { quantity: true } },
        },
      }),
      prisma.bankVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Payment", "Advanced Payment"] },
          ...(dateFilter ? { date: dateFilter } : {}),
        },
        select: {
          date: true,
          amount: true,
          partyName: true,
          narration: true,
          refNo: true,
        },
      }),
      prisma.cashVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          entryType: { in: ["Payment", "Advanced Payment"] },
          ...(dateFilter ? { date: dateFilter } : {}),
        },
        select: {
          date: true,
          amount: true,
          partyName: true,
          narration: true,
          refNo: true,
        },
      }),
      prisma.journalVoucher.findMany({
        where: {
          userId,
          isDeleted: false,
          ...(dateFilter ? { date: dateFilter } : {}),
        },
        select: {
          date: true,
          amount: true,
          debitAccountName: true,
          creditAccountName: true,
          narration: true,
          refNo: true,
        },
      }),
      prisma.purchaseInvoice.findMany({
        where: {
          userId,
          ...(dateFilter ? { invoiceDate: dateFilter } : {}),
        },
        select: {
          invoiceDate: true,
          netAmount: true,
          totalAmount: true,
          billingPartyName: true,
          remarks: true,
        },
      }),
    ]);

  const unitEvents = [];
  const storeLower = selectedWebstoreName.toLowerCase();

  for (const inv of salesInvoices) {
    const combined = `${inv.billingPartyName || ""} ${inv.consigneeName || ""} ${inv.companyName || ""} ${inv.remarks || ""}`.toLowerCase();
    if (combined.includes(storeLower)) {
      unitEvents.push({
        date: inv.invoiceDate,
        units: Number(inv.totalQuantity || 0),
      });
    }
  }

  if (unitEvents.length === 0) {
    for (const ord of orders) {
      const accName = String(ord.marketplaceAccount?.displayName || "").toLowerCase();
      const accCode = String(ord.marketplaceAccount?.sellerCode || "").toLowerCase();
      const accMp = String(ord.marketplaceAccount?.marketplace?.marketplaceName || "").toLowerCase();
      const channel = String(ord.salesChannel || "").toLowerCase();
      const matchesStore =
        (accName && accName === storeLower) ||
        (accCode && accCode === storeLower) ||
        (effectiveMarketplace &&
          (accMp === effectiveMarketplace.toLowerCase() ||
            channel.includes(effectiveMarketplace.toLowerCase())) &&
          accName === storeLower);
      if (matchesStore) {
        const qty = (ord.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0);
        if (qty > 0) {
          unitEvents.push({
            date: ord.purchaseDate || ord.createdAt,
            units: qty,
          });
        }
      }
    }
  }

  const adEvents = [];

  for (const bv of bankVouchers) {
    const text = `${bv.partyName || ""} ${bv.narration || ""} ${bv.refNo || ""}`;
    if (
      textMatchesAdKeywords(text) &&
      textMatchesStoreOrMarketplace(text, selectedWebstoreName, effectiveMarketplace)
    ) {
      adEvents.push({ date: bv.date, amount: Number(bv.amount || 0) });
    }
  }

  for (const cv of cashVouchers) {
    const text = `${cv.partyName || ""} ${cv.narration || ""} ${cv.refNo || ""}`;
    if (
      textMatchesAdKeywords(text) &&
      textMatchesStoreOrMarketplace(text, selectedWebstoreName, effectiveMarketplace)
    ) {
      adEvents.push({ date: cv.date, amount: Number(cv.amount || 0) });
    }
  }

  for (const jv of journalVouchers) {
    const text = `${jv.debitAccountName || ""} ${jv.creditAccountName || ""} ${jv.narration || ""} ${jv.refNo || ""}`;
    if (
      textMatchesAdKeywords(text) &&
      textMatchesStoreOrMarketplace(text, selectedWebstoreName, effectiveMarketplace)
    ) {
      adEvents.push({ date: jv.date, amount: Number(jv.amount || 0) });
    }
  }

  for (const pi of purchaseInvoices) {
    const text = `${pi.billingPartyName || ""} ${pi.remarks || ""}`;
    if (
      textMatchesAdKeywords(text) &&
      textMatchesStoreOrMarketplace(text, selectedWebstoreName, effectiveMarketplace)
    ) {
      adEvents.push({
        date: pi.invoiceDate,
        amount: Number(pi.netAmount || pi.totalAmount || 0),
      });
    }
  }

  const aggregated = buildPlaAnalysisRows({
    adEvents,
    unitEvents,
    page,
    limit,
  });

  return {
    filterOptions: {
      marketplaces,
      webstores,
    },
    ...aggregated,
  };
};
