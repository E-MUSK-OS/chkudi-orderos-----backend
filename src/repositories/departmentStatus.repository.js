import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureDepartmentStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "DepartmentStatusSnapshot" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "masterSku" TEXT NOT NULL DEFAULT '',
      "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "DepartmentStatusSnapshot_userId_lotNo_key"
    ON "DepartmentStatusSnapshot" ("userId", "lotNo");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function fmtDate(val) {
  if (!val) return "-";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10) || "-";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function deriveMasterSku(productSku, dbMasterSku) {
  if (dbMasterSku && String(dbMasterSku).trim()) return String(dbMasterSku).trim();
  const s = String(productSku || "").trim();
  if (!s) return "";
  const idx = s.lastIndexOf("-");
  return idx > 0 ? s.slice(0, idx) : s;
}

function toNum(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

function roundPct(num, den) {
  if (!den || den <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((num / den) * 100)));
}

export const getDepartmentStatusRepo = async (userId, filters = {}) => {
  await ensureDepartmentStatusTable();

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
    jwRows,
    riRows,
    rrRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT pt."lotNo",
              pt."productSku",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."startDate",
              pt."expCompletionDate",
              COALESCE(p."masterSku", '') AS "dbMasterSku",
              COALESCE(pv."imageUrl", pv."imgfileurl", '') AS "variantImageUrl"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p ON (p."sku" = pt."productSku" OR p."masterSku" = pt."productSku")
       LEFT JOIN "ProductVariant" pv ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(pt."productSku"))
       WHERE pt."userId" = $1 AND COALESCE(pt."lotNo", '') <> ''
       ORDER BY pt."lotNo" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              COALESCE(MAX("worksiteType"), 'In House') AS "worksiteType",
              MIN("orderDate") AS "issueDate",
              COALESCE(SUM("orderQty"), 0) AS "orderQty",
              COALESCE(SUM("cutQty"), 0) AS "cutQty",
              COALESCE(MAX("status"), 'Open') AS "status"
       FROM "CuttingOrder"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("returnQty"), 0) AS "returnQty",
              COALESCE(SUM("shortQty"), 0) AS "shortQty"
       FROM "CuttingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              COALESCE(MAX("worksiteType"), 'Out Side') AS "worksiteType",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "PreStitchingIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "PreStitchingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              COALESCE(MAX("worksiteType"), 'In House') AS "worksiteType",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "StitchingIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "StitchingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "PreFinishingIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "PreFinishingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "FinishingBundleIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "FinishingPcsIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short",
              COALESCE(SUM("stockInQty"), 0) AS "stockInQty"
       FROM "FinishingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              COALESCE(SUM("orderQty"), 0) AS "issued"
       FROM "InHouseJobWorkOrder"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MIN("issueDate") AS "issueDate",
              COALESCE(SUM("issueQty"), 0) AS "issued",
              COALESCE(SUM("receivedQty"), 0) AS "completed",
              COALESCE(SUM("pendingQty"), 0) AS "pending",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "RepairingIssue"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo",
              MAX("returnDate") AS "lastReturnDate",
              COALESCE(SUM("totalReturnQty"), 0) AS "completed",
              COALESCE(SUM("totalShortQty"), 0) AS "short"
       FROM "RepairingReturn"
       WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
       GROUP BY "lotNo"`,
      [userId]
    ),
  ]);

  const toMap = (rows) => new Map(rows.map((r) => [r.lotNo, r]));
  const coMap = toMap(coRows);
  const crMap = toMap(crRows);
  const psiMap = toMap(psiRows);
  const psrMap = toMap(psrRows);
  const siMap = toMap(siRows);
  const srMap = toMap(srRows);
  const pfiMap = toMap(pfiRows);
  const pfrMap = toMap(pfrRows);
  const fbiMap = toMap(fbiRows);
  const fpiMap = toMap(fpiRows);
  const frMap = toMap(frRows);
  const jwMap = toMap(jwRows);
  const riMap = toMap(riRows);
  const rrMap = toMap(rrRows);

  const masterSkuSet = new Set();
  const productSkuSet = new Set();
  const lotNoSet = new Set();

  const allLots = ptRows.map((pt) => {
    const lotNo = pt.lotNo;
    const productSku = pt.productSku || "";
    const masterSku = deriveMasterSku(productSku, pt.dbMasterSku);
    const imageUrl = pt.imageUrl || pt.variantImageUrl || "";

    if (masterSku) masterSkuSet.add(masterSku);
    if (productSku) productSkuSet.add(productSku);
    lotNoSet.add(lotNo);

    const targetQty = toNum(pt.targetQty);
    const co = coMap.get(lotNo);
    const cr = crMap.get(lotNo);
    const psi = psiMap.get(lotNo);
    const psr = psrMap.get(lotNo);
    const si = siMap.get(lotNo);
    const sr = srMap.get(lotNo);
    const pfi = pfiMap.get(lotNo);
    const pfr = pfrMap.get(lotNo);
    const fbi = fbiMap.get(lotNo);
    const fpi = fpiMap.get(lotNo);
    const fr = frMap.get(lotNo);
    const jw = jwMap.get(lotNo);
    const ri = riMap.get(lotNo);
    const rr = rrMap.get(lotNo);

    const orderQty = toNum(co?.orderQty);
    const cutQty = toNum(cr?.returnQty) || toNum(co?.cutQty);
    const cutShort = toNum(cr?.shortQty);
    const orderPendingQty = Math.max(0, targetQty - orderQty);
    const stockInQty = toNum(fr?.stockInQty);
    const totalShort = cutShort + toNum(psr?.short) + toNum(sr?.short) + toNum(pfr?.short) + toNum(fr?.short);
    const pendingStockInQty = Math.max(0, cutQty - stockInQty - totalShort);
    const prodDone = cutQty > 0 ? cutQty : orderQty;
    const prodPending = Math.max(0, targetQty - prodDone);
    const prodPct = roundPct(prodDone, targetQty);
    const worksiteType = co?.worksiteType || "In House";

    // Cutting stage
    const cutIssued = orderQty;
    const cutCompleted = cutQty;
    const cutInProcess = Math.max(0, cutIssued - cutCompleted - cutShort);
    const issuedInStitching = toNum(si?.issued);
    const issuedInPreStitch = toNum(psi?.issued);
    const issuedInJobWork = toNum(jw?.issued);
    const cutIssuedNext = issuedInStitching + issuedInPreStitch;
    const cutReady = Math.max(0, cutCompleted - cutIssuedNext - issuedInJobWork);

    // Pre Stitching stage
    const psIssued = issuedInPreStitch;
    const psCompleted = toNum(psr?.completed);
    const psShort = toNum(psr?.short);
    const psInProcess = Math.max(0, psIssued - psCompleted - psShort);
    const psIssuedNext = Math.min(psCompleted, issuedInStitching);
    const psReady = Math.max(0, psCompleted - psIssuedNext);

    // Stitching stage
    const stIssued = issuedInStitching;
    const stCompleted = toNum(sr?.completed);
    const stShort = toNum(sr?.short);
    const stInProcess = Math.max(0, stIssued - stCompleted - stShort);
    const pfIssued = toNum(pfi?.issued);
    const finIssued = toNum(fbi?.issued) + toNum(fpi?.issued);
    const stIssuedNext = Math.min(stCompleted, pfIssued + finIssued);
    const stReady = Math.max(0, stCompleted - stIssuedNext);

    // Pre Finishing stage
    const pfCompleted = toNum(pfr?.completed);
    const pfShort = toNum(pfr?.short);
    const pfInProcess = Math.max(0, pfIssued - pfCompleted - pfShort);
    const pfIssuedNext = Math.min(pfCompleted, finIssued);
    const pfReady = Math.max(0, pfCompleted - pfIssuedNext);

    // Finishing stage
    const finCompleted = toNum(fr?.completed);
    const finShort = toNum(fr?.short);
    const finInProcess = Math.max(0, finIssued - finCompleted - finShort);
    const finIssuedNext = stockInQty;
    const finReady = Math.max(0, finCompleted - stockInQty);

    // Repairing stage
    const repIssued = toNum(ri?.issued);
    const repCompleted = toNum(rr?.completed) || toNum(ri?.completed);
    const repShort = toNum(rr?.short) || toNum(ri?.short);
    const repInProcess = Math.max(0, repIssued - repCompleted - repShort);

    const stages = {
      Production: {
        active: true,
        worksiteType,
        issueDate: fmtDate(pt.startDate),
        lastReturnDate: fmtDate(pt.expCompletionDate),
        issued: targetQty,
        completed: prodDone,
        inProcess: prodPending,
        short: totalShort,
        readyForNext: 0,
        issuedInNext: 0,
        inJobWork: 0,
        progressPct: prodPct,
        orderQty,
        cutQty,
        orderPendingQty,
        stockInQty,
        pendingStockInQty,
      },
      Cutting: {
        active: cutIssued > 0 || cutCompleted > 0,
        worksiteType: co?.worksiteType || "In House",
        status: co?.status || "Open",
        issueDate: fmtDate(co?.issueDate),
        lastReturnDate: fmtDate(cr?.lastReturnDate),
        issued: cutIssued,
        completed: cutCompleted,
        inProcess: cutInProcess,
        short: cutShort,
        readyForNext: cutReady,
        issuedInNext: cutIssuedNext,
        inJobWork: issuedInJobWork,
        progressPct: roundPct(cutCompleted, cutIssued),
      },
      "Pre Stitching": {
        active: psIssued > 0 || psCompleted > 0,
        worksiteType: psi?.worksiteType || "Out Side",
        status: psInProcess > 0 ? "Open" : "Completed",
        issueDate: fmtDate(psi?.issueDate),
        lastReturnDate: fmtDate(psr?.lastReturnDate),
        issued: psIssued,
        completed: psCompleted,
        inProcess: psInProcess,
        short: psShort,
        readyForNext: psReady,
        issuedInNext: psIssuedNext,
        inJobWork: 0,
        progressPct: roundPct(psCompleted, psIssued),
      },
      Stitching: {
        active: stIssued > 0 || stCompleted > 0,
        worksiteType: si?.worksiteType || "In House",
        status: stInProcess > 0 ? "Open" : "Completed",
        issueDate: fmtDate(si?.issueDate),
        lastReturnDate: fmtDate(sr?.lastReturnDate),
        issued: stIssued,
        completed: stCompleted,
        inProcess: stInProcess,
        short: stShort,
        readyForNext: stReady,
        issuedInNext: stIssuedNext,
        inJobWork: 0,
        progressPct: roundPct(stCompleted, stIssued),
      },
      "Pre Finishing": {
        active: pfIssued > 0 || pfCompleted > 0,
        worksiteType: "In House",
        status: pfInProcess > 0 ? "Open" : "Completed",
        issueDate: fmtDate(pfi?.issueDate),
        lastReturnDate: fmtDate(pfr?.lastReturnDate),
        issued: pfIssued,
        completed: pfCompleted,
        inProcess: pfInProcess,
        short: pfShort,
        readyForNext: pfReady,
        issuedInNext: pfIssuedNext,
        inJobWork: 0,
        progressPct: roundPct(pfCompleted, pfIssued),
      },
      Finishing: {
        active: finIssued > 0 || finCompleted > 0,
        worksiteType: "In House",
        status: finInProcess > 0 ? "Open" : "Completed",
        issueDate: fmtDate(fbi?.issueDate || fpi?.issueDate),
        lastReturnDate: fmtDate(fr?.lastReturnDate),
        issued: finIssued,
        completed: finCompleted,
        inProcess: finInProcess,
        short: finShort,
        readyForNext: finReady,
        issuedInNext: finIssuedNext,
        inJobWork: 0,
        progressPct: roundPct(finCompleted, finIssued),
      },
      Repairing: {
        active: repIssued > 0 || repCompleted > 0,
        worksiteType: "In House",
        status: repInProcess > 0 ? "Open" : "Completed",
        issueDate: fmtDate(ri?.issueDate),
        lastReturnDate: fmtDate(rr?.lastReturnDate),
        issued: repIssued,
        completed: repCompleted,
        inProcess: repInProcess,
        short: repShort,
        readyForNext: 0,
        issuedInNext: 0,
        inJobWork: 0,
        progressPct: roundPct(repCompleted, repIssued),
      },
    };

    return {
      lotNo,
      productSku,
      masterSku,
      imageUrl,
      worksiteType,
      date: fmtDate(pt.startDate),
      expDate: fmtDate(pt.expCompletionDate),
      targetQty,
      orderQty,
      cutQty,
      orderPendingQty,
      shortQty: totalShort,
      stockInQty,
      pendingStockInQty,
      progressPct: prodPct,
      stages,
    };
  });

  // Persist lightweight snapshot for audit/fast lookup (non-blocking)
  for (const lot of allLots.slice(0, 200)) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "DepartmentStatusSnapshot" ("id", "userId", "lotNo", "productSku", "masterSku", "payload", "updatedAt")
       VALUES (md5($1 || ':' || $2), $1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT ("userId", "lotNo")
       DO UPDATE SET
         "productSku" = EXCLUDED."productSku",
         "masterSku" = EXCLUDED."masterSku",
         "payload" = EXCLUDED."payload",
         "updatedAt" = CURRENT_TIMESTAMP`,
      userId,
      lot.lotNo,
      lot.productSku,
      lot.masterSku,
      JSON.stringify({ targetQty: lot.targetQty, stockInQty: lot.stockInQty })
    ).catch(() => {});
  }

  const departmentFilter = String(filters.department || "").trim();
  const masterSkuFilter = String(filters.masterSku || "").trim();
  const productSkuFilter = String(filters.productSku || "").trim();
  const lotNoFilter = String(filters.lotNo || "").trim();
  const maxPendingQty =
    filters.maxPendingQty !== undefined && filters.maxPendingQty !== ""
      ? Number(filters.maxPendingQty)
      : null;

  const filteredLots = allLots.filter((l) => {
    if (masterSkuFilter && l.masterSku !== masterSkuFilter) return false;
    if (productSkuFilter && l.productSku !== productSkuFilter) return false;
    if (lotNoFilter && l.lotNo !== lotNoFilter) return false;
    if (maxPendingQty !== null && Number.isFinite(maxPendingQty)) {
      if (departmentFilter && l.stages[departmentFilter]) {
        if (l.stages[departmentFilter].inProcess > maxPendingQty) return false;
      } else if (l.pendingStockInQty > maxPendingQty) {
        return false;
      }
    }
    return true;
  });

  const departmentOrder = [
    "Production",
    "Cutting",
    "Pre Stitching",
    "Stitching",
    "Pre Finishing",
    "Finishing",
    "Repairing",
  ];

  const departments = departmentOrder
    .filter((dept) => !departmentFilter || dept === departmentFilter)
    .map((dept) => {
      const items = filteredLots
        .filter((l) => l.stages[dept]?.active)
        .map((l) => ({
          lotNo: l.lotNo,
          productSku: l.productSku,
          masterSku: l.masterSku,
          imageUrl: l.imageUrl,
          date: l.date,
          expDate: l.expDate,
          targetQty: l.targetQty,
          orderQty: l.orderQty,
          cutQty: l.cutQty,
          orderPendingQty: l.orderPendingQty,
          shortQty: l.shortQty,
          stockInQty: l.stockInQty,
          pendingStockInQty: l.pendingStockInQty,
          ...l.stages[dept],
        }));

      const totalIssued = items.reduce((s, i) => s + Number(i.issued || 0), 0);
      const totalInProcess = items.reduce((s, i) => s + Number(i.inProcess || 0), 0);
      const totalCompleted = items.reduce((s, i) => s + Number(i.completed || 0), 0);
      const totalShort = items.reduce((s, i) => s + Number(i.short || 0), 0);
      const completionPct =
        totalIssued > 0 ? Number(((totalCompleted / totalIssued) * 100).toFixed(1)) : 0;

      return {
        name: dept,
        lotCount: items.length,
        summary: {
          issued: totalIssued,
          inProcess: totalInProcess,
          completed: totalCompleted,
          short: totalShort,
          shortPct: totalIssued > 0 ? Math.round((totalShort / totalIssued) * 100) : 0,
          completionPct,
        },
        items,
      };
    })
    .filter((d) => d.name !== "Repairing" || d.lotCount > 0 || departmentFilter === "Repairing");

  return {
    departments,
    pipelineLots: filteredLots,
    filterOptions: {
      departments: departmentOrder,
      masterSkus: Array.from(masterSkuSet).sort(),
      productSkus: Array.from(productSkuSet).sort(),
      lotNos: Array.from(lotNoSet).sort(),
    },
  };
};
