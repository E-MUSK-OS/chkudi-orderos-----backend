import prisma from "../config/prisma.js";

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function toNum(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

function parseJsonArr(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function roundPct(num, den) {
  if (!den || den <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((num / den) * 100)));
}

function deriveMasterSku(sku, dbMasterSku) {
  if (dbMasterSku) return dbMasterSku;
  const s = String(sku || "").trim();
  if (!s) return "";
  return s.includes("-") ? s.replace(/-[^-]+$/, "") : s;
}

export const getProductionReportOptionsRepo = async (
  userId,
  includeAllCompany = true
) => {
  const whereUser = includeAllCompany ? "" : `WHERE pt."userId" = $1`;
  const params = includeAllCompany ? [] : [userId];

  const rows = await safeQuery(
    `SELECT DISTINCT
            pt."productSku",
            COALESCE(NULLIF(pt."category", ''), NULLIF(p."category", ''), 'General') AS "category",
            COALESCE(NULLIF(p."masterSku", ''), '') AS "dbMasterSku"
     FROM "ProductionTarget" pt
     LEFT JOIN "Product" p
       ON (
         LOWER(p."sku") = LOWER(pt."productSku")
         OR LOWER(p."masterSku") = LOWER(pt."productSku")
         OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''))
         OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''), '-(TO|BO)-', '-', 'i'))
       )
     ${whereUser}
     ORDER BY pt."productSku" ASC`,
    params
  );

  const categories = new Set();
  const masterSkus = new Set();
  const productSkus = new Set();
  const skuMeta = [];

  for (const r of rows) {
    const sku = String(r.productSku || "").trim();
    if (!sku) continue;
    const category = String(r.category || "General").trim();
    const masterSku = deriveMasterSku(sku, r.dbMasterSku);
    categories.add(category);
    if (masterSku) masterSkus.add(masterSku);
    productSkus.add(sku);
    skuMeta.push({ sku, masterSku, category });
  }

  return {
    categories: Array.from(categories).sort(),
    masterSkus: Array.from(masterSkus).sort(),
    productSkus: Array.from(productSkus).sort(),
    skuMeta,
  };
};

export const getProductionReportRepo = async (userId, filters = {}) => {
  const includeAllCompany =
    filters.includeAllCompany === undefined
      ? true
      : String(filters.includeAllCompany) !== "false";

  const userCond = includeAllCompany ? "1=1" : `"userId" = $1`;
  const ptUserCond = includeAllCompany ? "1=1" : `pt."userId" = $1`;
  const params = includeAllCompany ? [] : [userId];

  const [ptRows, coRows, crRows, frRows] = await Promise.all([
    safeQuery(
      `SELECT pt."userId",
              pt."lotNo",
              pt."productSku",
              COALESCE(NULLIF(pt."category", ''), NULLIF(p."category", ''), 'General') AS "category",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."sizeDetails",
              pt."startDate",
              pt."createdAt",
              COALESCE(NULLIF(p."masterSku", ''), '') AS "dbMasterSku",
              COALESCE(
                NULLIF(pv."imageUrl", ''),
                NULLIF(pv."imgfileurl", ''),
                NULLIF(p."imageUrl", ''),
                NULLIF(p."imgfileurl", ''),
                ''
              ) AS "variantImageUrl"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p
         ON (
           LOWER(p."sku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''))
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''), '-(TO|BO)-', '-', 'i'))
         )
       LEFT JOIN "ProductVariant" pv
         ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(pt."productSku"))
       WHERE ${ptUserCond} AND COALESCE(pt."lotNo", '') <> ''
       ORDER BY pt."lotNo" ASC`,
      params
    ),
    safeQuery(
      `SELECT "userId", "lotNo",
              COALESCE(SUM("orderQty"), 0) AS "orderQty",
              COALESCE(SUM("cutQty"), 0) AS "cutQty"
       FROM "CuttingOrder"
       WHERE ${userCond} AND COALESCE("lotNo", '') <> ''
       GROUP BY "userId", "lotNo"`,
      params
    ),
    safeQuery(
      `SELECT "userId", "lotNo",
              COALESCE("returnQty", 0) AS "returnQty",
              COALESCE("shortQty", 0) AS "shortQty",
              "sizeDetails"
       FROM "CuttingReturn"
       WHERE ${userCond}`,
      params
    ),
    safeQuery(
      `SELECT "userId", "lotNo",
              COALESCE("returnQty", 0) AS "returnQty",
              "pcsDetails"
       FROM "FinishingReturn"
       WHERE ${userCond}`,
      params
    ),
  ]);

  const coMap = new Map();
  for (const r of coRows) {
    coMap.set(`${r.userId}::${r.lotNo}`, r);
  }

  const crMap = new Map();
  for (const r of crRows) {
    const key = `${r.userId}::${r.lotNo}`;
    const prev = crMap.get(key) || { returnQty: 0, shortQty: 0, sizeMap: new Map() };
    prev.returnQty += toNum(r.returnQty);
    prev.shortQty += toNum(r.shortQty);
    for (const s of parseJsonArr(r.sizeDetails)) {
      const sz = String(s?.size || s?.name || "").trim();
      if (!sz) continue;
      const cur = prev.sizeMap.get(sz) || { cut: 0, short: 0 };
      cur.cut += toNum(s?.returnQty ?? s?.cutQty ?? s?.qty ?? 0);
      cur.short += toNum(s?.shortQty ?? 0);
      prev.sizeMap.set(sz, cur);
    }
    crMap.set(key, prev);
  }

  const frMap = new Map();
  for (const r of frRows) {
    const key = `${r.userId}::${r.lotNo}`;
    const prev = frMap.get(key) || { stockInQty: 0, sizeMap: new Map() };
    prev.stockInQty += toNum(r.returnQty);
    for (const s of parseJsonArr(r.pcsDetails)) {
      const sz = String(s?.size || s?.name || "").trim();
      if (!sz) continue;
      prev.sizeMap.set(sz, (prev.sizeMap.get(sz) || 0) + toNum(s?.returnQty ?? s?.qty ?? 0));
    }
    frMap.set(key, prev);
  }

  const fromDate = String(filters.fromDate || "").trim();
  const toDate = String(filters.toDate || "").trim();
  const filterCat = String(filters.category || "").trim();
  const filterMaster = String(filters.masterSku || "").trim();
  const filterSku = String(filters.productSku || "").trim();

  // Deduplicate ProductionTarget by (userId, lotNo)
  const seenLots = new Set();
  const skuGroups = new Map();

  for (const pt of ptRows) {
    const lotKey = `${pt.userId}::${pt.lotNo}`;
    if (seenLots.has(lotKey)) continue;
    seenLots.add(lotKey);

    const rawDt = pt.startDate || pt.createdAt;
    const isoDate = rawDt ? new Date(rawDt).toISOString().slice(0, 10) : "";
    if (fromDate && isoDate && isoDate < fromDate) continue;
    if (toDate && isoDate && isoDate > toDate) continue;

    const sku = String(pt.productSku || "").trim();
    if (!sku) continue;
    const category = String(pt.category || "General").trim();
    const masterSku = deriveMasterSku(sku, pt.dbMasterSku);

    if (filterCat && category !== filterCat) continue;
    if (filterMaster && masterSku !== filterMaster) continue;
    if (filterSku && sku !== filterSku) continue;

    const co = coMap.get(lotKey);
    const cr = crMap.get(lotKey);
    const fr = frMap.get(lotKey);

    const targetQty = toNum(pt.targetQty);
    const cuttingQty = Math.max(toNum(co?.cutQty), toNum(cr?.returnQty));
    const shortQty = toNum(cr?.shortQty);
    const stockInQty = toNum(fr?.stockInQty);
    const baseQty = cuttingQty > 0 ? cuttingQty : targetQty;
    const pendingQty = Math.max(0, baseQty - stockInQty);
    const shortPct = roundPct(shortQty, cuttingQty || targetQty);

    let lotStatus = "Pending";
    if (stockInQty > 0 && baseQty > 0 && stockInQty >= baseQty) {
      lotStatus = "Completed";
    } else if (cuttingQty > 0 || stockInQty > 0) {
      lotStatus = "In Progress";
    }

    if (!skuGroups.has(sku)) {
      skuGroups.set(sku, {
        sku,
        masterSku,
        category,
        imageUrl: pt.imageUrl || pt.variantImageUrl || "",
        lotsCount: 0,
        targetQty: 0,
        cuttingQty: 0,
        shortQty: 0,
        shortPct: 0,
        stockInQty: 0,
        pendingQty: 0,
        cadPrograms: 0,
        lots: [],
        sizeAgg: new Map(),
      });
    }

    const grp = skuGroups.get(sku);
    if (!grp.imageUrl && (pt.imageUrl || pt.variantImageUrl)) {
      grp.imageUrl = pt.imageUrl || pt.variantImageUrl;
    }
    grp.lotsCount += 1;
    grp.targetQty += targetQty;
    grp.cuttingQty += cuttingQty;
    grp.shortQty += shortQty;
    grp.stockInQty += stockInQty;
    grp.pendingQty += pendingQty;
    grp.lots.push({
      lotNo: pt.lotNo,
      targetQty,
      cuttingQty,
      shortQty,
      shortPct,
      stockInQty,
      pendingQty,
      status: lotStatus,
    });

    // Size breakdown for this lot
    const ptSizes = parseJsonArr(pt.sizeDetails);
    const totalPtSz = ptSizes.reduce(
      (acc, s) => acc + toNum(s?.qty ?? s?.orderQty ?? 0),
      0
    );
    for (const s of ptSizes) {
      const szName = String(s?.size || s?.name || "").trim();
      if (!szName) continue;
      const szTarget = toNum(s?.qty ?? s?.orderQty ?? 0);
      const ratio = totalPtSz > 0 ? szTarget / totalPtSz : 0;

      const crSz = cr?.sizeMap?.get(szName);
      const szCut = crSz ? crSz.cut : Math.round(cuttingQty * ratio);
      const szShort = crSz ? crSz.short : Math.round(shortQty * ratio);
      const frSz = fr?.sizeMap?.get(szName);
      const szStockIn = frSz !== undefined ? frSz : Math.round(stockInQty * ratio);
      const szPending = Math.max(0, (szCut > 0 ? szCut : szTarget) - szStockIn);

      const prevSz = grp.sizeAgg.get(szName) || {
        size: szName,
        targetQty: 0,
        cuttingQty: 0,
        shortQty: 0,
        stockInQty: 0,
        pendingQty: 0,
      };
      prevSz.targetQty += szTarget;
      prevSz.cuttingQty += szCut;
      prevSz.shortQty += szShort;
      prevSz.stockInQty += szStockIn;
      prevSz.pendingQty += szPending;
      grp.sizeAgg.set(szName, prevSz);
    }
  }

  const items = Array.from(skuGroups.values()).map((g) => {
    const sizes = Array.from(g.sizeAgg.values()).map((sz) => ({
      ...sz,
      shortPct: roundPct(sz.shortQty, sz.cuttingQty || sz.targetQty),
    }));
    return {
      sku: g.sku,
      masterSku: g.masterSku,
      category: g.category,
      imageUrl: g.imageUrl,
      lotsCount: g.lotsCount,
      targetQty: g.targetQty,
      cuttingQty: g.cuttingQty,
      shortQty: g.shortQty,
      shortPct: roundPct(g.shortQty, g.cuttingQty || g.targetQty),
      stockInQty: g.stockInQty,
      pendingQty: g.pendingQty,
      cadPrograms: g.cadPrograms,
      lots: g.lots,
      sizes,
    };
  });

  const summary = {
    totalItems: items.length,
    lotsCount: items.reduce((s, i) => s + i.lotsCount, 0),
    targetQty: items.reduce((s, i) => s + i.targetQty, 0),
    cuttingQty: items.reduce((s, i) => s + i.cuttingQty, 0),
    shortQty: items.reduce((s, i) => s + i.shortQty, 0),
    shortPct: 0,
    stockInQty: items.reduce((s, i) => s + i.stockInQty, 0),
    pendingQty: items.reduce((s, i) => s + i.pendingQty, 0),
  };
  summary.shortPct = roundPct(
    summary.shortQty,
    summary.cuttingQty || summary.targetQty
  );

  return { items, summary };
};
