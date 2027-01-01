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

function calcDaysBetween(startVal, endVal) {
  if (!startVal) return null;
  const start = new Date(startVal);
  const end = endVal ? new Date(endVal) : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diff = Math.max(0, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  return diff;
}

function norm(s) {
  return String(s || "").trim().toLowerCase();
}

function rowMatchesLotAndBundle(row, lotNo, bundleNo) {
  const cleanLot = String(lotNo || "").trim();
  const cleanBundle = String(bundleNo || "").trim();
  if (!cleanLot) return false;

  let lotMatch = false;
  const directLots = String(row.lotNo || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (directLots.includes(cleanLot)) lotMatch = true;

  const lotsArr = parseJsonArr(row.lots);
  if (lotsArr.some((l) => String(l?.lotNo || "").trim() === cleanLot)) {
    lotMatch = true;
  }

  const bundlesArr = parseJsonArr(row.bundles);
  if (bundlesArr.some((b) => String(b?.lotNo || "").trim() === cleanLot)) {
    lotMatch = true;
  }

  if (!lotMatch) return false;

  // If bundles array is present and has bundleNo entries, filter to matching bundleNo if possible
  if (cleanBundle && bundlesArr.length > 0) {
    const hasNamedBundles = bundlesArr.some((b) => b?.bundleNo || b?.bundle);
    if (hasNamedBundles) {
      return bundlesArr.some((b) => {
        const bLot = String(b?.lotNo || cleanLot).trim();
        const bNo = String(b?.bundleNo || b?.bundle || "").trim();
        return bLot === cleanLot && norm(bNo) === norm(cleanBundle);
      });
    }
  }
  return true;
}

function extractBundleQty(row, lotNo, bundleNo, field, fallbackField, defaultQty = 0) {
  const cleanLot = String(lotNo || "").trim();
  const cleanBundle = String(bundleNo || "").trim();
  const bundlesArr = parseJsonArr(row.bundles);

  if (cleanBundle && bundlesArr.length > 0) {
    const matched = bundlesArr.filter((b) => {
      const bLot = String(b?.lotNo || cleanLot).trim();
      const bNo = String(b?.bundleNo || b?.bundle || "").trim();
      return bLot === cleanLot && (!bNo || norm(bNo) === norm(cleanBundle));
    });
    if (matched.length > 0) {
      const sum = matched.reduce(
        (acc, b) => acc + toNum(b?.[field] ?? b?.[fallbackField] ?? b?.qty ?? 0),
        0
      );
      if (sum > 0) return sum;
    }
  }

  const lotsArr = parseJsonArr(row.lots);
  if (lotsArr.length > 0) {
    const matchedLots = lotsArr.filter((l) => String(l?.lotNo || "").trim() === cleanLot);
    if (matchedLots.length > 0) {
      const sum = matchedLots.reduce(
        (acc, l) => acc + toNum(l?.[field] ?? l?.[fallbackField] ?? 0),
        0
      );
      if (sum > 0) return sum;
    }
  }

  const direct = toNum(row?.[field] ?? row?.[fallbackField] ?? 0);
  if (direct > 0 && defaultQty > 0 && direct > defaultQty) {
    return defaultQty;
  }
  return direct;
}

export const getProductionHistoryByBarcodeRepo = async (userId, rawBarcode) => {
  const barcode = String(rawBarcode || "").trim();
  if (!barcode) {
    const err = new Error("Barcode is required");
    err.statusCode = 400;
    throw err;
  }

  const barcodeRows = await safeQuery(
    `SELECT "id", "lotNo", "productSku", "bundleNo", "size", "bundleQty", "bundleBarcode", "productBarcode"
     FROM "LotBundleBarcode"
     WHERE "userId" = $1
       AND (
         "bundleBarcode" = $2
         OR "productBarcode" = $2
         OR "scannedBarcodes"::text ILIKE $3
       )
     ORDER BY "createdAt" DESC
     LIMIT 1`,
    [userId, barcode, `%${barcode}%`]
  );

  const lbb = barcodeRows[0];
  if (!lbb) {
    const err = new Error(`No production history found for barcode "${barcode}"`);
    err.statusCode = 404;
    throw err;
  }

  const lotNo = String(lbb.lotNo || "").trim();
  const productSku = String(lbb.productSku || "").trim();
  const bundleNo = String(lbb.bundleNo || "").trim();
  const size = String(lbb.size || "").trim();
  const bundleQty = toNum(lbb.bundleQty);

  const [
    ptRows,
    empRows,
    coRows,
    crRows,
    psiRows,
    psrRows,
    siRows,
    srRows,
    subStitchRows,
    pfiRows,
    pfrRows,
    fbiRows,
    fpiRows,
    frRows,
    repIssueRows,
    repRetRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT pt."lotNo", pt."productSku", pt."totalQty", pt."startDate", pt."expCompletionDate", pt."createdAt",
              COALESCE(pt."imageUrl", '') AS "ptImageUrl",
              COALESCE(p."brand", '') AS "brand",
              COALESCE(p."category", '') AS "category",
              COALESCE(
                NULLIF(pv."imageUrl", ''),
                NULLIF(pv."imgfileurl", ''),
                NULLIF(p."imageUrl", ''),
                NULLIF(p."imgfileurl", ''),
                NULLIF(pt."imageUrl", ''),
                ''
              ) AS "imageUrl"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p
         ON (
           LOWER(p."sku") = LOWER(COALESCE(NULLIF($3, ''), pt."productSku"))
           OR LOWER(p."masterSku") = LOWER(COALESCE(NULLIF($3, ''), pt."productSku"))
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(COALESCE(NULLIF($3, ''), pt."productSku"), '-[^-]+$', ''))
           OR LOWER(p."masterSku") = LOWER(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(NULLIF($3, ''), pt."productSku"), '-[^-]+$', ''), '-(TO|BO)-', '-', 'i'))
         )
       LEFT JOIN "ProductVariant" pv
         ON (pv."userId" = pt."userId" AND LOWER(pv."variantSku") = LOWER(COALESCE(NULLIF($3, ''), pt."productSku")))
       WHERE pt."userId" = $1 AND pt."lotNo" = $2
       ORDER BY pt."createdAt" DESC
       LIMIT 1`,
      [userId, lotNo, productSku]
    ),
    safeQuery(
      `SELECT "id", "fullName", "employeeId", "machineCode", "photoUrl", "department"
       FROM "Employee"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "id", "worksiteType", "partyName", "orderDate", "orderQty", "cutQty", "status"
       FROM "CuttingOrder"
       WHERE "userId" = $1 AND "lotNo" = $2
       ORDER BY "createdAt" ASC`,
      [userId, lotNo]
    ),
    safeQuery(
      `SELECT "cprNo", "returnDate", "partyName", "returnQty", "shortQty", "lots", "bundles"
       FROM "CuttingReturn"
       WHERE "userId" = $1
       ORDER BY "returnDate" ASC, "createdAt" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "processName", "returnDate", "returnQty", "shortQty"
       FROM "PreStitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "issueDate", "expDate", "qty"
       FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "returnDate", "returnQty", "shortQty"
       FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "srNo", "entryDate", "recordType", "processName", "lotNo", "masterName", "workerName", "workerId", "lots", "bundles", "issueQty", "receivedQty", "shortQty"
       FROM "SubStitchingIssueReturn" WHERE "userId" = $1 ORDER BY "entryDate" ASC, "createdAt" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "PreFinishingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "processName", "returnDate", "returnQty", "shortQty"
       FROM "PreFinishingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "FinishingBundleIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "FinishingPcsIssue" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "issueDate" ASC`,
      [userId, lotNo]
    ),
    safeQuery(
      `SELECT "lotNo", "partyName", "processName", "returnDate", "returnQty", "shortQty"
       FROM "FinishingReturn" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "returnDate" ASC`,
      [userId, lotNo]
    ),
    safeQuery(
      `SELECT "repairingNo", "issueDate", "partyName", "department", "issueQty", "receivedQty", "shortQty", "pendingQty", "status"
       FROM "RepairingIssue" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "issueDate" ASC`,
      [userId, lotNo]
    ),
    safeQuery(
      `SELECT "returnNo", "returnDate", "partyName", "totalReturnQty", "totalShortQty"
       FROM "RepairingReturn" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "returnDate" ASC`,
      [userId, lotNo]
    ),
  ]);

  // Index employees by normalized fullName or id
  const empByName = new Map();
  const empById = new Map();
  for (const e of empRows) {
    if (e.fullName) empByName.set(norm(e.fullName), e);
    if (e.id) empById.set(String(e.id), e);
  }

  const getEmpMeta = (name, id) => {
    const e = (id && empById.get(String(id))) || (name && empByName.get(norm(name))) || null;
    return {
      name: String(name || e?.fullName || "-").trim() || "-",
      code: e?.employeeId ? `#${e.employeeId}` : e?.machineCode ? `#${e.machineCode}` : "",
      photoUrl: e?.photoUrl || "",
    };
  };

  const pt = ptRows[0] || {};

  // 1. Cutting
  const matchingCr = crRows.filter((r) => rowMatchesLotAndBundle(r, lotNo, bundleNo));
  const cutRecords = [];
  if (coRows.length > 0 || matchingCr.length > 0) {
    const firstCo = coRows[0] || {};
    const firstCr = matchingCr[0] || {};
    const master = getEmpMeta(firstCr.partyName || firstCo.partyName);
    const retQty = matchingCr.reduce(
      (s, r) => s + extractBundleQty(r, lotNo, bundleNo, "returnQty", "qty", bundleQty),
      0
    );
    const shortQty = matchingCr.reduce(
      (s, r) => s + extractBundleQty(r, lotNo, bundleNo, "shortQty", "short", 0),
      0
    );
    const issuedDateRaw = firstCo.orderDate || firstCr.returnDate;
    const returnedDateRaw = matchingCr[matchingCr.length - 1]?.returnDate || null;
    cutRecords.push({
      id: "cutting-1",
      processName: "CUTTING",
      masterName: master.name,
      masterCode: master.code,
      masterPhoto: master.photoUrl,
      issuedQty: bundleQty,
      returnedQty: retQty || (matchingCr.length > 0 ? bundleQty : 0),
      shortQty,
      pendingQty: Math.max(0, bundleQty - (retQty || 0) - shortQty),
      issuedDate: formatDdmmyyyy(issuedDateRaw),
      returnedDate: returnedDateRaw ? formatDdmmyyyy(returnedDateRaw) : null,
      days: calcDaysBetween(issuedDateRaw, returnedDateRaw),
      status: returnedDateRaw ? "Done" : "Active",
      subWorkers: [],
    });
  }

  // Helper to build standard Issue + Return stage records
  const buildStageRecords = (stageKey, issues, returns, defaultProcess) => {
    const filteredIssues = issues.filter((r) => rowMatchesLotAndBundle(r, lotNo, bundleNo));
    const filteredReturns = returns.filter((r) => rowMatchesLotAndBundle(r, lotNo, bundleNo));
    if (filteredIssues.length === 0 && filteredReturns.length === 0) return [];

    const groups = new Map();
    for (const iss of filteredIssues) {
      const proc = String(iss.processName || defaultProcess).trim();
      const party = String(iss.partyName || "-").trim();
      const key = `${norm(proc)}::${norm(party)}`;
      if (!groups.has(key)) {
        groups.set(key, {
          processName: proc,
          partyName: party,
          issuedQty: 0,
          returnedQty: 0,
          shortQty: 0,
          issuedDateRaw: iss.issueDate,
          returnedDateRaw: null,
        });
      }
      const g = groups.get(key);
      g.issuedQty += extractBundleQty(iss, lotNo, bundleNo, "qty", "issueQty", bundleQty);
      if (iss.issueDate && (!g.issuedDateRaw || new Date(iss.issueDate) < new Date(g.issuedDateRaw))) {
        g.issuedDateRaw = iss.issueDate;
      }
    }

    for (const ret of filteredReturns) {
      const proc = String(ret.processName || defaultProcess).trim();
      const party = String(ret.partyName || "-").trim();
      const key = `${norm(proc)}::${norm(party)}`;
      if (!groups.has(key)) {
        groups.set(key, {
          processName: proc,
          partyName: party,
          issuedQty: 0,
          returnedQty: 0,
          shortQty: 0,
          issuedDateRaw: ret.returnDate,
          returnedDateRaw: ret.returnDate,
        });
      }
      const g = groups.get(key);
      g.returnedQty += extractBundleQty(ret, lotNo, bundleNo, "returnQty", "qty", bundleQty);
      g.shortQty += extractBundleQty(ret, lotNo, bundleNo, "shortQty", "short", 0);
      if (ret.returnDate && (!g.returnedDateRaw || new Date(ret.returnDate) > new Date(g.returnedDateRaw))) {
        g.returnedDateRaw = ret.returnDate;
      }
    }

    return Array.from(groups.values()).map((g, idx) => {
      const master = getEmpMeta(g.partyName);
      const pendingQty = Math.max(0, g.issuedQty - g.returnedQty - g.shortQty);
      const isDone = g.returnedDateRaw && pendingQty === 0 && g.issuedQty > 0;
      return {
        id: `${stageKey}-${idx + 1}`,
        processName: g.processName.toUpperCase(),
        masterName: master.name,
        masterCode: master.code,
        masterPhoto: master.photoUrl,
        issuedQty: g.issuedQty,
        returnedQty: g.returnedQty,
        shortQty: g.shortQty,
        pendingQty,
        issuedDate: formatDdmmyyyy(g.issuedDateRaw),
        returnedDate: g.returnedDateRaw ? formatDdmmyyyy(g.returnedDateRaw) : null,
        days: calcDaysBetween(g.issuedDateRaw, g.returnedDateRaw),
        status: isDone ? "Done" : "Active",
        subWorkers: [],
      };
    });
  };

  // 2. Pre-Stitching
  const preStitchingRecords = buildStageRecords("pre-stitching", psiRows, psrRows, "Pre-Stitching");

  // 3. Stitching + SubStitching workers
  const stitchingRecords = buildStageRecords("stitching", siRows, srRows, "Stitching");
  const matchedSubStitch = subStitchRows.filter((r) => rowMatchesLotAndBundle(r, lotNo, bundleNo));
  if (matchedSubStitch.length > 0 && stitchingRecords.length > 0) {
    const subWorkersMap = new Map();
    for (const sw of matchedSubStitch) {
      const wName = String(sw.workerName || "-").trim();
      const proc = String(sw.processName || "Stitching").trim();
      const emp = getEmpMeta(wName, sw.workerId);
      const key = `${norm(wName)}::${norm(proc)}`;
      if (!subWorkersMap.has(key)) {
        subWorkersMap.set(key, {
          name: emp.name,
          code: emp.code,
          photoUrl: emp.photoUrl,
          processName: proc,
          pieces: 0,
        });
      }
      const entry = subWorkersMap.get(key);
      const qty = toNum(sw.receivedQty || sw.issueQty || bundleQty);
      entry.pieces += bundleQty > 0 && qty > bundleQty ? bundleQty : qty;
    }
    stitchingRecords[0].subWorkers = Array.from(subWorkersMap.values());
  }

  // 4. Pre-Finishing
  const preFinishingRecords = buildStageRecords("pre-finishing", pfiRows, pfrRows, "Pre-Finishing");

  // 5. Finishing
  const finishingRecords = buildStageRecords(
    "finishing",
    [...fbiRows, ...fpiRows],
    frRows,
    "Finishing"
  );

  // 6. Repairing
  const repairingRecords = repIssueRows.map((ri, idx) => {
    const master = getEmpMeta(ri.partyName);
    const ret = repRetRows[idx] || null;
    const issued = toNum(ri.issueQty);
    const received = toNum(ri.receivedQty || ret?.totalReturnQty);
    const short = toNum(ri.shortQty || ret?.totalShortQty);
    const pending = Math.max(0, issued - received - short);
    const retDate = ret?.returnDate || null;
    return {
      id: `repairing-${idx + 1}`,
      processName: String(ri.department || "REPAIRING").toUpperCase(),
      masterName: master.name,
      masterCode: master.code,
      masterPhoto: master.photoUrl,
      issuedQty: issued,
      returnedQty: received,
      shortQty: short,
      pendingQty: pending,
      issuedDate: formatDdmmyyyy(ri.issueDate),
      returnedDate: retDate ? formatDdmmyyyy(retDate) : null,
      days: calcDaysBetween(ri.issueDate, retDate),
      status: pending === 0 && issued > 0 ? "Done" : "Active",
      subWorkers: [],
    };
  });

  const makeStage = (key, label, records, isCutting = false) => {
    if (!records.length) {
      return {
        key,
        label,
        status: "Not Started",
        doneCount: 0,
        totalCount: 0,
        records: [],
      };
    }
    const doneCount = records.filter((r) => r.status === "Done").length;
    const allDone = doneCount === records.length;
    return {
      key,
      label,
      status: isCutting && !allDone ? "Active" : allDone ? "Done" : "Active",
      doneCount,
      totalCount: records.length,
      records,
    };
  };

  const stages = [
    makeStage("cutting", "Cutting", cutRecords, true),
    makeStage("pre_stitching", "Pre-Stitching", preStitchingRecords),
    makeStage("stitching", "Stitching", stitchingRecords),
    makeStage("pre_finishing", "Pre-Finishing", preFinishingRecords),
    makeStage("finishing", "Finishing", finishingRecords),
    makeStage("repairing", "Repairing", repairingRecords),
  ];

  const totalShort = stages.reduce(
    (sum, st) => sum + st.records.reduce((s, r) => s + toNum(r.shortQty), 0),
    0
  );
  const totalRepairs = repairingRecords.reduce((s, r) => s + toNum(r.issuedQty), 0);

  return {
    summary: {
      sku: productSku || pt.productSku || "-",
      barcode: barcode,
      bundleBarcode: lbb.bundleBarcode || "",
      productBarcode: lbb.productBarcode || "",
      bundleNo: bundleNo || "-",
      size: size || "-",
      bundleQty,
      brand: String(pt.brand || "-").trim() || "-",
      category: String(pt.category || "-").trim() || "-",
      lotNo: lotNo || "-",
      lotQuantity: toNum(pt.totalQty),
      startDate: formatDdmmyyyy(pt.startDate || pt.createdAt),
      expiryDate: formatDdmmyyyy(pt.expCompletionDate),
      short: totalShort,
      repairs: totalRepairs,
      imageUrl: pt.imageUrl || "",
    },
    stages,
  };
};
