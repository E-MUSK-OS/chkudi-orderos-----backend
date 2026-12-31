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
      `SELECT DISTINCT ON (pt."lotNo")
              pt."lotNo",
              pt."productSku",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."startDate",
              pt."expCompletionDate",
              COALESCE(p."masterSku", '') AS "dbMasterSku",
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
       LEFT JOIN "ProductVariant" pv ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(pt."productSku"))
       WHERE pt."userId" = $1 AND COALESCE(pt."lotNo", '') <> ''
       ORDER BY pt."lotNo" ASC, NULLIF(COALESCE(p."imageUrl", p."imgfileurl", ''), '') NULLS LAST`,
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
    const psCompleted = toNum(psr?.completed);
    const issuedInJobWork = toNum(jw?.issued);
    const cutIssuedNext =
      issuedInPreStitch > 0
        ? issuedInPreStitch + Math.max(0, issuedInStitching - psCompleted)
        : issuedInStitching;
    const cutReady = Math.max(0, cutCompleted - cutIssuedNext - issuedInJobWork);

    // Pre Stitching stage
    const psIssued = issuedInPreStitch;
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

let planningTableEnsured = false;

async function ensurePlanningTable() {
  if (planningTableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "DepartmentStatusPlanning" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "isPlanningComplete" BOOLEAN NOT NULL DEFAULT false,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "DepartmentStatusPlanning_userId_lotNo_key"
    ON "DepartmentStatusPlanning" ("userId", "lotNo");
  `);
  planningTableEnsured = true;
}

function parseJsonArr(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

function extractColorFromSku(sku) {
  const s = String(sku || "").trim();
  const idx = s.lastIndexOf("-");
  return idx > 0 ? s.slice(idx + 1).trim() : "-";
}

export const getLotPlanningRepo = async (userId, lotNo) => {
  await ensurePlanningTable();
  const cleanLot = String(lotNo || "").trim();
  if (!cleanLot) {
    const err = new Error("Lot No is required.");
    err.statusCode = 400;
    throw err;
  }

  const [
    ptRows,
    planningRows,
    deskLot,
    mioRows,
    materials,
    challanItems,
    returnDnItems,
    employees,
  ] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", COALESCE("totalQty", 0) AS "targetQty", COALESCE("status", 'In Progress') AS "status"
       FROM "ProductionTarget"
       WHERE "userId" = $1 AND "lotNo" = $2
       LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "isPlanningComplete"
       FROM "DepartmentStatusPlanning"
       WHERE "userId" = $1 AND "lotNo" = $2
       LIMIT 1`,
      [userId, cleanLot]
    ),
    prisma.materialOrderDeskLot
      .findUnique({
        where: { userId_lotNo: { userId, lotNo: cleanLot } },
        include: { requirements: true },
      })
      .catch(() => null),
    safeQuery(
      `SELECT "department", "items"
       FROM "MaterialIssueOrder"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    prisma.material
      .findMany({
        where: { userId, isActive: true },
        select: {
          id: true,
          sku: true,
          masterSku: true,
          materialName: true,
          category: true,
          unit: true,
          openingStock: true,
        },
      })
      .catch(() => []),
    prisma.materialPurchaseChallanItem
      .findMany({
        where: { challan: { userId } },
        select: { sku: true, receivedQty: true },
      })
      .catch(() => []),
    prisma.materialPurchaseDebitNoteItem
      .findMany({
        where: { debitNote: { userId, debitNoteType: "Return" } },
        select: { sku: true, qty: true },
      })
      .catch(() => []),
    prisma.employee
      .findMany({
        where: { userId },
        select: { id: true, fullName: true, email: true },
        orderBy: { fullName: "asc" },
      })
      .catch(() => []),
  ]);

  const pt = ptRows[0] || {};
  const targetQty = Number(pt.targetQty || deskLot?.quantity || 0);
  const productSku = pt.productSku || deskLot?.productSku || "";
  const status = pt.status || deskLot?.status || "In Progress";
  const isPlanningComplete = Boolean(planningRows[0]?.isPlanningComplete);

  const stockBySku = new Map();
  const matBySku = new Map();
  for (const m of materials) {
    const opening = Number(m.openingStock) || 0;
    for (const rawKey of [m.sku, m.masterSku, m.materialName]) {
      const k = String(rawKey || "").trim().toLowerCase();
      if (!k) continue;
      if (!matBySku.has(k)) matBySku.set(k, m);
      if (!stockBySku.has(k)) stockBySku.set(k, opening);
    }
  }
  for (const ci of challanItems) {
    const k = String(ci.sku || "").trim().toLowerCase();
    if (k) stockBySku.set(k, (stockBySku.get(k) || 0) + (Number(ci.receivedQty) || 0));
  }
  for (const ri of returnDnItems) {
    const k = String(ri.sku || "").trim().toLowerCase();
    if (k) stockBySku.set(k, Math.max(0, (stockBySku.get(k) || 0) - (Number(ri.qty) || 0)));
  }

  const fabrics = [];
  const trims = [];
  const seenFab = new Set();
  const seenTrim = new Set();

  const pushItem = (rawSku, category, deptName, reqQty, unit, isPrimary = false) => {
    const sku = String(rawSku || "").trim();
    if (!sku) return;
    const key = sku.toLowerCase();
    const mat = matBySku.get(key);
    const resolvedUnit = String(unit || mat?.unit || (category === "Fabric" ? "KG" : "PCS")).toUpperCase();
    const requiredQty = Math.round(Number(reqQty || 0) * 100) / 100;
    const perUnitQty = targetQty > 0 ? Math.round((requiredQty / targetQty) * 1000) / 1000 : 0;
    const realStock = Math.round((stockBySku.get(key) || 0) * 100) / 100;
    const availableStock = realStock;
    const shortSurplus = Math.round((availableStock - requiredQty) * 100) / 100;

    if (category === "Fabric") {
      if (seenFab.has(key)) return;
      seenFab.add(key);
      fabrics.push({
        id: `fab-${fabrics.length + 1}`,
        sku,
        color: extractColorFromSku(sku),
        perUnitQty,
        unit: resolvedUnit,
        requiredQty,
        realStock,
        availableStock,
        shortSurplus,
        isPrimary: isPrimary || fabrics.length === 0,
      });
    } else {
      const trimKey = `${key}::${deptName}`;
      if (seenTrim.has(trimKey)) return;
      seenTrim.add(trimKey);
      trims.push({
        id: `trim-${trims.length + 1}`,
        sku,
        department: deptName || "Stitching",
        perUnitQty,
        unit: resolvedUnit,
        requiredQty,
        realStock,
        availableStock,
        shortSurplus,
      });
    }
  };

  for (const r of deskLot?.requirements || []) {
    const cat = String(r.category || "").toLowerCase() === "trim" ? "Trim" : "Fabric";
    pushItem(r.sku, cat, cat === "Fabric" ? "Cutting" : "Stitching", r.requiredQty, r.unit);
  }

  for (const mio of mioRows) {
    const dept = mio.department || "Cutting";
    for (const it of parseJsonArr(mio.items)) {
      const sku = it?.sku || it?.materialSku || it?.productSku || "";
      const mat = matBySku.get(String(sku).trim().toLowerCase());
      const unit = String(it?.unit || mat?.unit || "PCS").toUpperCase();
      const isFabric =
        String(mat?.category || "").toLowerCase().includes("fabric") ||
        (dept === "Cutting" && (unit === "KG" || unit === "MTR"));
      pushItem(sku, isFabric ? "Fabric" : "Trim", dept, it?.qty ?? it?.issueQty ?? 0, unit);
    }
  }

  const users = employees.map((e) => ({
    id: e.id,
    name: e.fullName || e.email || "User",
    email: e.email || "",
  }));

  return {
    lotNo: cleanLot,
    productSku,
    targetQty,
    status,
    isPlanningComplete,
    fabrics,
    trims,
    users,
  };
};

export const toggleLotPlanningCompleteRepo = async (userId, lotNo, isPlanningComplete) => {
  await ensurePlanningTable();
  const cleanLot = String(lotNo || "").trim();
  const val = Boolean(isPlanningComplete);
  await prisma.$executeRawUnsafe(
    `INSERT INTO "DepartmentStatusPlanning" ("id", "userId", "lotNo", "isPlanningComplete", "updatedAt")
     VALUES (md5($1 || ':' || $2), $1, $2, $3, CURRENT_TIMESTAMP)
     ON CONFLICT ("userId", "lotNo")
     DO UPDATE SET
       "isPlanningComplete" = EXCLUDED."isPlanningComplete",
       "updatedAt" = CURRENT_TIMESTAMP`,
    userId,
    cleanLot,
    val
  );
  return { lotNo: cleanLot, isPlanningComplete: val };
};

export const notifyPlanningUserRepo = async (userId, lotNo, { targetUserId, section, skus = [] }) => {
  const cleanLot = String(lotNo || "").trim();
  const cleanSkus = (Array.isArray(skus) ? skus : []).filter(Boolean);
  if (!targetUserId || cleanSkus.length === 0) {
    const err = new Error("Please select a user and at least one item.");
    err.statusCode = 400;
    throw err;
  }

  await prisma.notification
    .create({
      data: {
        userId,
        title: `Planning Alert · ${cleanLot} (${section || "Material"})`,
        message: `Assigned ${cleanSkus.join(", ")} for lot ${cleanLot} (Target user: ${targetUserId}).`,
        type: "SYSTEM",
        entityId: cleanLot,
        entityType: "ProductionPlanning",
      },
    })
    .catch(() => null);

  return { sent: true, count: cleanSkus.length };
};

export const getLotCuttingDetailRepo = async (userId, lotNo) => {
  const cleanLot = String(lotNo || "").trim();
  if (!cleanLot) {
    const err = new Error("Lot No is required.");
    err.statusCode = 400;
    throw err;
  }

  const [ptRows, coRows, crRows, deskLot, mioRows, mrnRows] = await Promise.all([
    safeQuery(
      `SELECT DISTINCT ON (pt."lotNo")
              pt."lotNo",
              pt."productSku",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."sizeDetails",
              pt."expCompletionDate",
              COALESCE(
                NULLIF(pv."imageUrl", ''),
                NULLIF(pv."imgfileurl", ''),
                NULLIF(p."imageUrl", ''),
                NULLIF(p."imgfileurl", ''),
                ''
              ) AS "fallbackImageUrl"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p
         ON (
           LOWER(p."sku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''))
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''), '-(TO|BO)-', '-', 'i'))
         )
       LEFT JOIN "ProductVariant" pv ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(pt."productSku"))
       WHERE pt."userId" = $1 AND pt."lotNo" = $2
       ORDER BY pt."lotNo" ASC, NULLIF(COALESCE(p."imageUrl", p."imgfileurl", ''), '') NULLS LAST
       LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "worksiteType", "partyName", "expReqDate", "orderQty", "cutQty"
       FROM "CuttingOrder"
       WHERE "userId" = $1 AND "lotNo" = $2
       ORDER BY "createdAt" DESC`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "returnQty", "shortQty", "bundleCount", "sizeDetails", "bundles"
       FROM "CuttingReturn"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    prisma.materialOrderDeskLot
      .findUnique({
        where: { userId_lotNo: { userId, lotNo: cleanLot } },
        include: { requirements: true },
      })
      .catch(() => null),
    safeQuery(
      `SELECT "items"
       FROM "MaterialIssueOrder"
       WHERE "userId" = $1 AND "lotNo" = $2 AND LOWER(COALESCE("department", '')) = 'cutting'`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "items"
       FROM "MaterialReturnNote"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
  ]);

  const pt = ptRows[0] || {};
  const targetQty = Number(pt.targetQty || 0);
  const productSku = pt.productSku || "";
  const imageUrl = pt.imageUrl || pt.fallbackImageUrl || "";
  const worksiteType = coRows[0]?.worksiteType || "In House";
  const partyName = coRows.find((r) => r.partyName)?.partyName || "-";
  const expDateRaw = coRows.find((r) => r.expReqDate)?.expReqDate || pt.expCompletionDate || null;
  const expCompletionDate = fmtDate(expDateRaw);

  const orderQty = coRows.reduce((s, r) => s + Number(r.orderQty || 0), 0);
  const returnQty =
    crRows.reduce((s, r) => s + Number(r.returnQty || 0), 0) ||
    coRows.reduce((s, r) => s + Number(r.cutQty || 0), 0);
  const shortQty = crRows.reduce((s, r) => s + Number(r.shortQty || 0), 0);
  const pendingQty = Math.max(0, orderQty - returnQty - shortQty);

  let overdueDays = 0;
  if (expDateRaw && pendingQty > 0) {
    const expMs = new Date(expDateRaw).getTime();
    if (!Number.isNaN(expMs) && Date.now() > expMs) {
      overdueDays = Math.floor((Date.now() - expMs) / 86400000);
    }
  }

  // Size-wise breakdown
  const sizeMap = new Map();
  const ensureSize = (sz) => {
    const k = String(sz || "").trim();
    if (!k) return null;
    if (!sizeMap.has(k)) {
      sizeMap.set(k, {
        size: k,
        targetQty: 0,
        orderQty: 0,
        returnQty: 0,
        bundleCount: 0,
        shortQty: 0,
        pendingQty: 0,
      });
    }
    return sizeMap.get(k);
  };

  for (const s of parseJsonArr(pt.sizeDetails)) {
    const row = ensureSize(s.size || s.name);
    if (row) row.targetQty += Number(s.qty ?? s.targetQty ?? 0);
  }

  for (const cr of crRows) {
    for (const s of parseJsonArr(cr.sizeDetails)) {
      const row = ensureSize(s.size || s.name);
      if (row) {
        row.returnQty += Number(s.returnQty ?? s.qty ?? 0);
        row.bundleCount += Number(s.bundleCount ?? 0);
        row.shortQty += Number(s.shortQty ?? 0);
      }
    }
  }

  // If CuttingOrder didn't store per-size orderQty, mirror targetQty when orderQty matches
  const sizeRows = Array.from(sizeMap.values()).map((r) => {
    const ord = r.orderQty > 0 ? r.orderQty : targetQty > 0 && orderQty > 0 ? Math.round((r.targetQty / targetQty) * orderQty) : r.targetQty;
    const pend = Math.max(0, ord - r.returnQty - r.shortQty);
    return { ...r, orderQty: ord, pendingQty: pend };
  });

  // Material details breakdown
  const matMap = new Map();
  const ensureMat = (rawSku, unit = "MTR") => {
    const sku = String(rawSku || "").trim();
    if (!sku) return null;
    const k = sku.toLowerCase();
    if (!matMap.has(k)) {
      matMap.set(k, {
        sku,
        unit: String(unit || "MTR").toUpperCase(),
        requiredQty: 0,
        issuedQty: 0,
        usedQty: 0,
        returnQty: 0,
        shortQty: 0,
        balanceQty: 0,
      });
    }
    return matMap.get(k);
  };

  for (const r of deskLot?.requirements || []) {
    if (String(r.category || "").toLowerCase() === "trim") continue;
    const row = ensureMat(r.sku, r.unit);
    if (row) row.requiredQty += Number(r.requiredQty || 0);
  }
  for (const mio of mioRows) {
    for (const it of parseJsonArr(mio.items)) {
      const row = ensureMat(it?.sku || it?.materialSku || it?.productSku, it?.unit);
      if (row) row.issuedQty += Number(it?.qty ?? it?.issueQty ?? 0);
    }
  }
  for (const mrn of mrnRows) {
    for (const it of parseJsonArr(mrn.items)) {
      const row = ensureMat(it?.sku || it?.materialSku || it?.productSku, it?.unit);
      if (row) row.returnQty += Number(it?.qty ?? it?.returnQty ?? 0);
    }
  }

  const materialRows = Array.from(matMap.values()).map((m) => {
    const used = Math.max(0, m.issuedQty - m.returnQty);
    const shortVal = m.requiredQty > 0 ? Math.max(0, Math.round((m.requiredQty - m.issuedQty) * 100) / 100) : 0;
    const balance = Math.round((m.issuedQty - used - m.returnQty) * 100) / 100;
    return {
      ...m,
      requiredQty: Math.round(m.requiredQty * 100) / 100,
      issuedQty: Math.round(m.issuedQty * 100) / 100,
      usedQty: Math.round(used * 100) / 100,
      returnQty: Math.round(m.returnQty * 100) / 100,
      shortQty: shortVal,
      balanceQty: balance,
    };
  });

  return {
    lotNo: cleanLot,
    productSku,
    imageUrl,
    targetQty,
    orderQty,
    returnQty,
    shortQty,
    pendingQty,
    worksiteType,
    partyName,
    expCompletionDate,
    overdueDays,
    sizeRows,
    materialRows,
  };
};

const STAGE_TABLE_MAP = {
  "Pre Stitching": {
    title: "PreStitching",
    issueTable: "PreStitchingIssue",
    returnTable: "PreStitchingReturn",
    defaultWorksite: "Out Side",
  },
  Stitching: {
    title: "Stitching",
    issueTable: "StitchingIssue",
    returnTable: "StitchingReturn",
    defaultWorksite: "In House",
  },
  "Pre Finishing": {
    title: "PreFinishing",
    issueTable: "PreFinishingIssue",
    returnTable: "PreFinishingReturn",
    defaultWorksite: "In House",
  },
  Finishing: {
    title: "Finishing",
    issueTable: "FinishingPcsIssue",
    returnTable: "FinishingReturn",
    defaultWorksite: "In House",
  },
  "Job Work": {
    title: "JobWork",
    issueTable: "OutSideJobWorkIssue",
    returnTable: "OutSideJobWorkReturn",
    defaultWorksite: "Out Side",
  },
  Repairing: {
    title: "Repairing",
    issueTable: "RepairingIssue",
    returnTable: "RepairingReturn",
    defaultWorksite: "In House",
  },
};

export const getLotStageDetailRepo = async (userId, department, lotNo) => {
  const cleanDept = String(department || "").trim();
  const cleanLot = String(lotNo || "").trim();
  const cfg = STAGE_TABLE_MAP[cleanDept];
  if (!cfg || !cleanLot) {
    const err = new Error("Valid department and Lot No are required.");
    err.statusCode = 400;
    throw err;
  }

  const [ptRows, issueRows, returnRows] = await Promise.all([
    safeQuery(
      `SELECT DISTINCT ON (pt."lotNo")
              pt."lotNo",
              pt."productSku",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
              COALESCE(pt."totalQty", 0) AS "targetQty",
              pt."sizeDetails",
              COALESCE(
                NULLIF(pv."imageUrl", ''),
                NULLIF(pv."imgfileurl", ''),
                NULLIF(p."imageUrl", ''),
                NULLIF(p."imgfileurl", ''),
                ''
              ) AS "fallbackImageUrl"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p
         ON (
           LOWER(p."sku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(pt."productSku")
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''))
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(REGEXP_REPLACE(pt."productSku", '-[^-]+$', ''), '-(TO|BO)-', '-', 'i'))
         )
       LEFT JOIN "ProductVariant" pv ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(pt."productSku"))
       WHERE pt."userId" = $1 AND pt."lotNo" = $2
       ORDER BY pt."lotNo" ASC, NULLIF(COALESCE(p."imageUrl", p."imgfileurl", ''), '') NULLS LAST
       LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE("worksiteType", '${cfg.defaultWorksite}') AS "worksiteType",
              COALESCE("partyName", '-') AS "partyName",
              COALESCE("processName", '') AS "processName",
              "expDate",
              COALESCE("qty", 0) AS "qty"
       FROM "${cfg.issueTable}"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE("partyName", '-') AS "partyName",
              COALESCE("processName", '') AS "processName",
              COALESCE("returnQty", 0) AS "returnQty",
              COALESCE("shortQty", 0) AS "shortQty"
       FROM "${cfg.returnTable}"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
  ]);

  const pt = ptRows[0] || {};
  const productSku = pt.productSku || "";
  const imageUrl = pt.imageUrl || pt.fallbackImageUrl || "";
  const ptSizes = parseJsonArr(pt.sizeDetails)
    .map((s) => ({
      size: String(s.size || s.name || "").trim(),
      qty: Number(s.qty ?? s.targetQty ?? 0),
    }))
    .filter((s) => s.size);
  const ptTotal = ptSizes.reduce((sum, s) => sum + s.qty, 0) || Number(pt.targetQty || 0);

  const issueQty = issueRows.reduce((s, r) => s + Number(r.qty || 0), 0);
  const returnQty = returnRows.reduce((s, r) => s + Number(r.returnQty || 0), 0);
  const shortQty = returnRows.reduce((s, r) => s + Number(r.shortQty || 0), 0);
  const surplusQty = Math.max(0, returnQty - issueQty);
  const pendingTotalQty = Math.max(0, issueQty - returnQty - shortQty);
  let stockInQty = returnQty;
  if (cleanDept === "Finishing") {
    const finStockRows = await safeQuery(
      `SELECT COALESCE(SUM("stockInQty"), 0) AS "stockInQty"
       FROM "FinishingReturn"
       WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    );
    stockInQty = Number(finStockRows[0]?.stockInQty || returnQty);
  }

  const cardMap = new Map();
  for (const r of issueRows) {
    const party = String(r.partyName || "-").trim() || "-";
    const proc = String(r.processName || "").trim();
    const key = `${party}::${proc}`;
    if (!cardMap.has(key)) {
      cardMap.set(key, {
        worksiteType: r.worksiteType || cfg.defaultWorksite,
        partyName: party,
        processName: proc,
        expDateRaw: r.expDate || null,
        issueQty: 0,
        returnQty: 0,
        shortQty: 0,
      });
    }
    const c = cardMap.get(key);
    c.issueQty += Number(r.qty || 0);
    if (!c.expDateRaw && r.expDate) c.expDateRaw = r.expDate;
  }

  for (const r of returnRows) {
    const party = String(r.partyName || "-").trim() || "-";
    const proc = String(r.processName || "").trim();
    const key = `${party}::${proc}`;
    let c = cardMap.get(key);
    if (!c && cardMap.size === 1) {
      c = Array.from(cardMap.values())[0];
    } else if (!c) {
      c = {
        worksiteType: cfg.defaultWorksite,
        partyName: party,
        processName: proc,
        expDateRaw: null,
        issueQty: 0,
        returnQty: 0,
        shortQty: 0,
      };
      cardMap.set(key, c);
    }
    c.returnQty += Number(r.returnQty || 0);
    c.shortQty += Number(r.shortQty || 0);
  }

  const distributeBySize = (total) => {
    if (ptSizes.length === 0 || ptTotal <= 0) return [];
    let remaining = total;
    return ptSizes.map((s, idx) => {
      const val =
        idx === ptSizes.length - 1
          ? Math.max(0, remaining)
          : Math.round((s.qty / ptTotal) * total);
      remaining -= val;
      return val;
    });
  };

  const partyCards = Array.from(cardMap.values()).map((c) => {
    const pendingQty = Math.max(0, c.issueQty - c.returnQty - c.shortQty);
    const isCompleted = c.issueQty > 0 && pendingQty === 0;
    let overdueDays = 0;
    let daysLeft = 0;
    if (c.expDateRaw && pendingQty > 0) {
      const ms = new Date(c.expDateRaw).getTime();
      if (!Number.isNaN(ms)) {
        if (Date.now() > ms) {
          overdueDays = Math.floor((Date.now() - ms) / 86400000);
        } else {
          daysLeft = Math.ceil((ms - Date.now()) / 86400000);
        }
      }
    }
    const issArr = distributeBySize(c.issueQty);
    const retArr = distributeBySize(c.returnQty);
    const shArr = distributeBySize(c.shortQty);
    const sizeRows = ptSizes.map((s, idx) => {
      const iq = issArr[idx] || 0;
      const rq = retArr[idx] || 0;
      const sq = shArr[idx] || 0;
      return {
        size: s.size,
        issueQty: iq,
        returnQty: rq,
        shortQty: sq,
        pendingQty: Math.max(0, iq - rq - sq),
      };
    });

    return {
      worksiteType: c.worksiteType,
      partyName: c.partyName,
      processName: c.processName || (cleanDept === "Finishing" ? "Finishing" : ""),
      expCompletionDate: fmtDate(c.expDateRaw),
      isCompleted,
      overdueDays,
      daysLeft,
      issueQty: c.issueQty,
      returnQty: c.returnQty,
      shortQty: c.shortQty,
      pendingQty,
      sizeRows,
    };
  });

  return {
    department: cleanDept,
    title: cfg.title,
    lotNo: cleanLot,
    productSku,
    imageUrl,
    issueQty,
    returnQty,
    stockInQty,
    shortQty,
    surplusQty,
    pendingQty: pendingTotalQty,
    partyCards,
  };
};
