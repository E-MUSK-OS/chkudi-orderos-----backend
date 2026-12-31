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

function formatDdmmyyyy(d) {
  if (!d) return "-";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "-";
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function roundPct(num, den) {
  if (!den || den <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((num / den) * 100)));
}

function accumulateByLot(rows, qtyFields) {
  const map = new Map();
  const ensure = (lotNo) => {
    const key = String(lotNo || "").trim();
    if (!key) return null;
    if (!map.has(key)) {
      const base = {};
      for (const f of qtyFields) base[f] = 0;
      map.set(key, base);
    }
    return map.get(key);
  };

  for (const r of rows) {
    const lotsArr = parseJsonArr(r.lots);
    if (lotsArr.length > 0) {
      for (const l of lotsArr) {
        const entry = ensure(l?.lotNo);
        if (!entry) continue;
        for (const f of qtyFields) {
          const val =
            f === "issued"
              ? l?.issued ?? l?.qty ?? 0
              : f === "completed"
                ? l?.completed ?? l?.returnQty ?? 0
                : f === "short"
                  ? l?.short ?? l?.shortQty ?? 0
                  : l?.[f];
          entry[f] += toNum(val);
        }
      }
      continue;
    }

    const rawLots = String(r.lotNo || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawLots.length === 1) {
      const entry = ensure(rawLots[0]);
      if (entry) {
        for (const f of qtyFields) entry[f] += toNum(r[f]);
      }
    } else if (rawLots.length > 1) {
      const bundles = parseJsonArr(r.bundles);
      if (bundles.length > 0) {
        for (const b of bundles) {
          const entry = ensure(b?.lotNo);
          if (!entry) continue;
          for (const f of qtyFields) {
            entry[f] += toNum(b?.[f] ?? b?.qty ?? b?.returnQty ?? 0);
          }
        }
      } else {
        const entry = ensure(rawLots[0]);
        if (entry) {
          for (const f of qtyFields) entry[f] += toNum(r[f]);
        }
      }
    }
  }
  return map;
}

export const getLotReportRepo = async (userId, filters = {}) => {
  const [
    ptRows,
    coRows,
    crRows,
    psiRows,
    psrRows,
    siRows,
    srRows,
    pfiRows,
    pfrRows,
    fbiRows,
    fpiRows,
    frRows,
    jwIssueRows,
    jwReturnRows,
    riRows,
    rrRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT DISTINCT ON (pt."lotNo")
              pt."lotNo",
              pt."productSku",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."startDate",
              pt."expCompletionDate",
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
       WHERE pt."userId" = $1 AND COALESCE(pt."lotNo", '') <> ''
       ORDER BY pt."lotNo" ASC, NULLIF(COALESCE(p."imageUrl", p."imgfileurl", ''), '') NULLS LAST`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              COALESCE(MAX("worksiteType"), 'In House') AS "worksiteType",
              COALESCE(SUM("orderQty"), 0) AS "orderQty",
              COALESCE(SUM("cutQty"), 0) AS "cutQty"
       FROM "CuttingOrder"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles",
              COALESCE("returnQty", 0) AS "returnQty",
              COALESCE("shortQty", 0) AS "shortQty"
       FROM "CuttingReturn"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", COALESCE("qty", 0) AS "issued"
       FROM "PreStitchingIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "PreStitchingReturn" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", COALESCE("qty", 0) AS "issued"
       FROM "StitchingIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "StitchingReturn" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", COALESCE("qty", 0) AS "issued"
       FROM "PreFinishingIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "PreFinishingReturn" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", COALESCE("qty", 0) AS "issued"
       FROM "FinishingBundleIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("qty", 0) AS "issued"
       FROM "FinishingPcsIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "FinishingReturn" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("qty", 0) AS "issued"
       FROM "OutSideJobWorkIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "OutSideJobWorkReturn" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("qty", 0) AS "issued"
       FROM "RepairingIssue" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", COALESCE("returnQty", 0) AS "completed", COALESCE("shortQty", 0) AS "short"
       FROM "RepairingReturn" WHERE "userId" = $1`,
      [userId]
    ),
  ]);

  const coMap = new Map(coRows.map((r) => [r.lotNo, r]));
  const crMap = accumulateByLot(crRows, ["returnQty", "shortQty"]);
  const psiMap = accumulateByLot(psiRows, ["issued"]);
  const psrMap = accumulateByLot(psrRows, ["completed", "short"]);
  const siMap = accumulateByLot(siRows, ["issued"]);
  const srMap = accumulateByLot(srRows, ["completed", "short"]);
  const pfiMap = accumulateByLot(pfiRows, ["issued"]);
  const pfrMap = accumulateByLot(pfrRows, ["completed", "short"]);
  const fbiMap = accumulateByLot(fbiRows, ["issued"]);
  const fpiMap = accumulateByLot(fpiRows, ["issued"]);
  const frMap = accumulateByLot(frRows, ["completed", "short"]);
  const jwiMap = accumulateByLot(jwIssueRows, ["issued"]);
  const jwrMap = accumulateByLot(jwReturnRows, ["completed", "short"]);
  const riMap = accumulateByLot(riRows, ["issued"]);
  const rrMap = accumulateByLot(rrRows, ["completed", "short"]);

  const makeStage = (issued, completed, short) => {
    const iss = toNum(issued);
    const com = toNum(completed);
    const shrt = toNum(short);
    const pen = Math.max(0, iss - com - shrt);
    const active = iss > 0 || com > 0 || shrt > 0;
    return { active, issued: iss, completed: com, short: shrt, pending: pen };
  };

  const allItems = ptRows.map((pt) => {
    const lotNo = pt.lotNo;
    const co = coMap.get(lotNo);
    const cr = crMap.get(lotNo);
    const targetQty = toNum(pt.targetQty);
    const orderQty = toNum(co?.orderQty);
    const cutCompleted = Math.max(toNum(co?.cutQty), toNum(cr?.returnQty));
    const cutShort = toNum(cr?.shortQty);

    const cutting = makeStage(orderQty, cutCompleted, cutShort);
    const jobWork = makeStage(
      jwiMap.get(lotNo)?.issued,
      jwrMap.get(lotNo)?.completed,
      jwrMap.get(lotNo)?.short
    );
    const preStitching = makeStage(
      psiMap.get(lotNo)?.issued,
      psrMap.get(lotNo)?.completed,
      psrMap.get(lotNo)?.short
    );
    const stitching = makeStage(
      siMap.get(lotNo)?.issued,
      srMap.get(lotNo)?.completed,
      srMap.get(lotNo)?.short
    );
    const preFinishing = makeStage(
      pfiMap.get(lotNo)?.issued,
      pfrMap.get(lotNo)?.completed,
      pfrMap.get(lotNo)?.short
    );
    const repairing = makeStage(
      riMap.get(lotNo)?.issued,
      rrMap.get(lotNo)?.completed,
      rrMap.get(lotNo)?.short
    );
    const finIssued = toNum(fbiMap.get(lotNo)?.issued) + toNum(fpiMap.get(lotNo)?.issued);
    const finCompleted = toNum(frMap.get(lotNo)?.completed);
    const finShort = toNum(frMap.get(lotNo)?.short);
    const finishing = makeStage(finIssued, finCompleted, finShort);

    const stockInQty = finCompleted;
    const stockInDen = orderQty > 0 ? orderQty : targetQty;
    const stockInPct = roundPct(stockInQty, stockInDen);

    const worksiteType = co?.worksiteType || "In House";
    let status = "In Progress";
    if (stockInQty > 0 && stockInDen > 0 && stockInQty >= stockInDen) {
      status = "Completed";
    } else if (!cutting.active && !stitching.active && !finishing.active) {
      status = "Pending";
    }

    return {
      lotNo,
      productSku: pt.productSku || "",
      imageUrl: pt.imageUrl || pt.variantImageUrl || "",
      worksiteType,
      status,
      startDate: formatDdmmyyyy(pt.startDate),
      expCompletionDate: formatDdmmyyyy(pt.expCompletionDate),
      rawStartDate: pt.startDate ? new Date(pt.startDate).toISOString().slice(0, 10) : "",
      targetQty,
      stockInQty,
      stockInPct,
      stages: {
        cutting,
        jobWork,
        preStitching,
        stitching,
        preFinishing,
        repairing,
        finishing,
      },
    };
  });

  // Apply query filters
  const q = String(filters.search || "").trim().toLowerCase();
  const statusFilter = String(filters.status || "").trim();
  const siteFilter = String(filters.site || "").trim();
  const fromDate = String(filters.fromDate || "").trim();
  const toDate = String(filters.toDate || "").trim();

  const filtered = allItems.filter((item) => {
    if (q) {
      const hit =
        item.lotNo.toLowerCase().includes(q) ||
        item.productSku.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        item.worksiteType.toLowerCase().includes(q);
      if (!hit) return false;
    }
    if (statusFilter && item.status !== statusFilter) return false;
    if (siteFilter && item.worksiteType !== siteFilter) return false;
    if (fromDate && item.rawStartDate && item.rawStartDate < fromDate) return false;
    if (toDate && item.rawStartDate && item.rawStartDate > toDate) return false;
    return true;
  });

  const stageKeys = [
    "cutting",
    "jobWork",
    "preStitching",
    "stitching",
    "preFinishing",
    "repairing",
    "finishing",
  ];

  const totals = {
    count: filtered.length,
    targetQty: 0,
    stockInQty: 0,
    stockInPct: 0,
    stages: Object.fromEntries(
      stageKeys.map((k) => [k, { issued: 0, completed: 0, short: 0, pending: 0 }])
    ),
  };

  for (const item of filtered) {
    totals.targetQty += item.targetQty;
    totals.stockInQty += item.stockInQty;
    for (const k of stageKeys) {
      totals.stages[k].issued += item.stages[k].issued;
      totals.stages[k].completed += item.stages[k].completed;
      totals.stages[k].short += item.stages[k].short;
      totals.stages[k].pending += item.stages[k].pending;
    }
  }
  totals.stockInPct = roundPct(totals.stockInQty, totals.targetQty);

  return {
    items: filtered,
    totals,
    filterOptions: {
      statuses: ["In Progress", "Completed", "Pending"],
      sites: ["In House", "Out Side"],
    },
  };
};
