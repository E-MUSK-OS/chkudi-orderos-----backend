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

function rowMatchesLot(row, targetLot) {
  const clean = String(targetLot || "").trim();
  if (!clean) return false;
  const direct = String(row.lotNo || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (direct.includes(clean)) return true;
  for (const l of parseJsonArr(row.lots)) {
    if (String(l?.lotNo || "").trim() === clean) return true;
  }
  for (const b of parseJsonArr(row.bundles)) {
    if (String(b?.lotNo || "").trim() === clean) return true;
  }
  return false;
}

function extractQtyForLot(row, targetLot, field, fallbackField) {
  const lotsArr = parseJsonArr(row.lots);
  if (lotsArr.length > 0) {
    let sum = 0;
    for (const l of lotsArr) {
      if (String(l?.lotNo || "").trim() === targetLot) {
        sum += toNum(l?.[field] ?? l?.[fallbackField] ?? 0);
      }
    }
    return sum;
  }
  const direct = String(row.lotNo || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (direct.length <= 1) {
    return toNum(row[field] ?? row[fallbackField] ?? 0);
  }
  const bundles = parseJsonArr(row.bundles);
  if (bundles.length > 0) {
    let sum = 0;
    for (const b of bundles) {
      if (String(b?.lotNo || "").trim() === targetLot) {
        sum += toNum(b?.[field] ?? b?.[fallbackField] ?? b?.qty ?? b?.returnQty ?? 0);
      }
    }
    return sum;
  }
  return toNum(row[field] ?? row[fallbackField] ?? 0);
}

export const getLotLifeCycleOptionsRepo = async (userId) => {
  const rows = await safeQuery(
    `SELECT DISTINCT ON ("lotNo") "lotNo", "productSku"
     FROM "ProductionTarget"
     WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
     ORDER BY "lotNo" ASC`,
    [userId]
  );
  return rows.map((r) => ({
    lotNo: String(r.lotNo || "").trim(),
    productSku: String(r.productSku || "").trim(),
  }));
};

export const getLotLifeCycleRepo = async (userId, lotNo) => {
  const cleanLot = String(lotNo || "").trim();
  if (!cleanLot) {
    const err = new Error("Lot No is required.");
    err.statusCode = 400;
    throw err;
  }

  const [
    ptRows,
    coRows,
    clrRows,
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
  ] = await Promise.all([
    safeQuery(
      `SELECT pt."lotNo", pt."productSku", pt."color", pt."partyName",
              pt."totalQty", pt."sizeDetails", pt."startDate", pt."expCompletionDate", pt."createdAt",
              COALESCE(pt."imageUrl", '') AS "imageUrl",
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
       WHERE pt."userId" = $1 AND pt."lotNo" = $2
       ORDER BY pt."createdAt" DESC
       LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "id", "worksiteType", "partyName", "orderDate", "expReqDate", "orderQty", "cutQty", "status"
       FROM "CuttingOrder"
       WHERE "userId" = $1 AND "lotNo" = $2
       ORDER BY "createdAt" ASC`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "cplrNo", "entryDate", "partyName", "noOfBatch", "noOfLayers", "noOfPcs", "layerDetails", "lots"
       FROM "CuttingLayerReturn"
       WHERE "userId" = $1
       ORDER BY "entryDate" ASC, "createdAt" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "cprNo", "returnDate", "partyName", "returnQty", "shortQty", "lots", "bundles", "sizeDetails"
       FROM "CuttingReturn"
       WHERE "userId" = $1
       ORDER BY "returnDate" ASC, "createdAt" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "issueDate", "expDate", "qty"
       FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "partyName", "returnDate", "returnQty", "shortQty"
       FROM "PreStitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "issueDate", "expDate", "qty"
       FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "partyName", "returnDate", "returnQty", "shortQty"
       FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "PreFinishingIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "partyName", "processName", "returnDate", "returnQty", "shortQty"
       FROM "PreFinishingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "lots", "bundles", "partyName", "worksiteType", "processName", "issueDate", "expDate", "qty"
       FROM "FinishingBundleIssue" WHERE "userId" = $1 ORDER BY "issueDate" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "partyName", "worksiteType", "processName", "issueDate", "expDate", "pcsDetails", "qty"
       FROM "FinishingPcsIssue" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "issueDate" ASC`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "lotNo", "partyName", "processName", "pcsDetails", "returnDate", "returnQty", "shortQty"
       FROM "FinishingReturn" WHERE "userId" = $1 AND "lotNo" = $2 ORDER BY "returnDate" ASC`,
      [userId, cleanLot]
    ),
  ]);

  const pt = ptRows[0] || {};
  const targetQty = toNum(pt.totalQty);
  const ptSizes = parseJsonArr(pt.sizeDetails);
  const sizeLabels = ptSizes
    .map((s) => String(s?.size || s?.name || "").trim())
    .filter(Boolean);

  // Order Summary
  const orderSummaryRows = coRows.map((co) => {
    const oq = toNum(co.orderQty);
    const totalPtSz = ptSizes.reduce(
      (acc, s) => acc + toNum(s?.qty ?? s?.orderQty ?? 0),
      0
    );
    const sizeQtyMap = {};
    let remaining = Math.round(oq);
    ptSizes.forEach((s, idx) => {
      const sz = String(s?.size || s?.name || "").trim();
      if (!sz) return;
      const raw = toNum(s?.qty ?? s?.orderQty ?? 0);
      const q =
        idx === ptSizes.length - 1
          ? Math.max(0, remaining)
          : Math.min(remaining, Math.round((raw / (totalPtSz || 1)) * oq));
      remaining = Math.max(0, remaining - q);
      sizeQtyMap[sz] = q;
    });
    return {
      masterName: co.partyName || pt.partyName || "In House",
      orderDate: formatDdmmyyyy(co.orderDate),
      expectedDate: formatDdmmyyyy(co.expReqDate),
      sizeQtyMap,
      ordered: oq,
    };
  });

  // Layering
  const matchedLayering = clrRows.filter((r) => rowMatchesLot(r, cleanLot));
  const layeringRows = [];
  let layerQty = 0;
  for (const clr of matchedLayering) {
    layerQty += toNum(clr.noOfPcs);
    const details = parseJsonArr(clr.layerDetails);
    const entryDate = formatDdmmyyyy(clr.entryDate);
    if (details.length > 0) {
      for (const d of details) {
        const rawCfg = parseJsonArr(d.sizeDetails || d.sizes || d.configuration);
        layeringRows.push({
          batchNo: d.batchNo || clr.noOfBatch || clr.cplrNo || "-",
          fabricSku: d.fabricSku || d.sku || "-",
          takaNo: d.takaNo || "-",
          noOfLayers: toNum(d.noOfLayers ?? d.layers ?? clr.noOfLayers),
          totalPcs: toNum(d.totalPcs ?? d.pcs ?? clr.noOfPcs),
          usedQty: toNum(d.usedQty ?? d.qty ?? 0),
          shortQty: toNum(d.shortQty ?? 0),
          masterName: clr.partyName || "-",
          entryDate,
          width: d.width ? `${d.width} inch` : "-",
          length: d.length ? `${d.length} mtr` : "-",
          weight: d.weight ? `${d.weight} kg` : "-",
          configSizes: rawCfg.map((c) => ({
            size: String(c?.size || c?.name || "-"),
            qty: toNum(c?.qty ?? c?.pcs ?? 0),
          })),
        });
      }
    } else {
      layeringRows.push({
        batchNo: clr.noOfBatch || clr.cplrNo || "-",
        fabricSku: "-",
        takaNo: "-",
        noOfLayers: toNum(clr.noOfLayers),
        totalPcs: toNum(clr.noOfPcs),
        usedQty: 0,
        shortQty: 0,
        masterName: clr.partyName || "-",
        entryDate,
        width: "-",
        length: "-",
        weight: "-",
        configSizes: [],
      });
    }
  }

  // Bundling (CuttingReturn)
  const matchedCr = crRows.filter((r) => rowMatchesLot(r, cleanLot));
  const bundlingRows = [];
  let cutReturnQty = 0;
  let cutShortQty = 0;
  let cutLastReturnDate = "-";
  for (const cr of matchedCr) {
    cutReturnQty += extractQtyForLot(cr, cleanLot, "returnQty", "qty");
    cutShortQty += extractQtyForLot(cr, cleanLot, "shortQty", "short");
    if (cr.returnDate) cutLastReturnDate = formatDdmmyyyy(cr.returnDate);
    for (const b of parseJsonArr(cr.bundles)) {
      if (b.lotNo && String(b.lotNo).trim() !== cleanLot) continue;
      bundlingRows.push({
        bundleNo: b.bundleNo || b.batchNo || "-",
        size: b.size || "-",
        qty: toNum(b.returnQty ?? b.qty ?? b.cutQty ?? 0),
        shortQty: toNum(b.shortQty ?? 0),
      });
    }
  }

  const cuttingOrdered = coRows.reduce((s, r) => s + toNum(r.orderQty), 0);
  const cuttingCut = Math.max(
    coRows.reduce((s, r) => s + toNum(r.cutQty), 0),
    cutReturnQty
  );
  const cuttingPending = Math.max(0, cuttingOrdered - cuttingCut - cutShortQty);

  const summarizeStage = (
    issueList,
    returnList,
    number,
    key,
    title,
    subtitle,
    hasProcessCol = false
  ) => {
    const issMatched = issueList.filter((r) => rowMatchesLot(r, cleanLot));
    const retMatched = returnList.filter((r) => rowMatchesLot(r, cleanLot));
    const ordered = issMatched.reduce(
      (s, r) => s + extractQtyForLot(r, cleanLot, "qty", "issued"),
      0
    );
    const received = retMatched.reduce(
      (s, r) => s + extractQtyForLot(r, cleanLot, "returnQty", "completed"),
      0
    );
    const short = retMatched.reduce(
      (s, r) => s + extractQtyForLot(r, cleanLot, "shortQty", "short"),
      0
    );
    const pending = Math.max(0, ordered - received - short);

    const masterMap = new Map();
    const ensureMaster = (party, processName, worksite) => {
      const pName = String(party || "-").trim() || "-";
      const proc = hasProcessCol ? String(processName || title).trim() || title : "";
      const k = `${pName}::${proc}`;
      if (!masterMap.has(k)) {
        masterMap.set(k, {
          masterName: pName,
          processName: proc,
          worksite: worksite || "In-House",
          issued: 0,
          returned: 0,
          short: 0,
          pending: 0,
          issuedDate: "-",
          returnDate: "-",
          expectedDate: "-",
          detailMap: new Map(),
        });
      }
      return masterMap.get(k);
    };

    for (const r of issMatched) {
      const row = ensureMaster(r.partyName, r.processName, r.worksiteType);
      row.issued += extractQtyForLot(r, cleanLot, "qty", "issued");
      if (r.issueDate) row.issuedDate = formatDdmmyyyy(r.issueDate);
      if (r.expDate) row.expectedDate = formatDdmmyyyy(r.expDate);
      if (r.worksiteType) row.worksite = r.worksiteType;
      for (const b of parseJsonArr(r.bundles || r.pcsDetails)) {
        if (b?.lotNo && String(b.lotNo).trim() !== cleanLot) continue;
        const bKey = hasProcessCol
          ? String(b?.size || "All")
          : String(b?.bundleNo || b?.size || "-");
        const cur = row.detailMap.get(bKey) || {
          size: String(b?.size || "-"),
          bundle: String(b?.bundleNo || "-"),
          employee: String(b?.employeeName || b?.workerName || r.partyName || "-"),
          issued: 0,
          returned: 0,
          short: 0,
        };
        cur.issued += toNum(b?.qty ?? b?.bundleQty ?? 0);
        row.detailMap.set(bKey, cur);
      }
    }
    for (const r of retMatched) {
      const row = ensureMaster(r.partyName, r.processName, r.worksiteType);
      row.returned += extractQtyForLot(r, cleanLot, "returnQty", "completed");
      row.short += extractQtyForLot(r, cleanLot, "shortQty", "short");
      if (r.returnDate) row.returnDate = formatDdmmyyyy(r.returnDate);
      for (const b of parseJsonArr(r.bundles || r.pcsDetails || r.sizeDetails)) {
        if (b?.lotNo && String(b.lotNo).trim() !== cleanLot) continue;
        const bKey = hasProcessCol
          ? String(b?.size || "All")
          : String(b?.bundleNo || b?.size || "-");
        const cur = row.detailMap.get(bKey) || {
          size: String(b?.size || "-"),
          bundle: String(b?.bundleNo || "-"),
          employee: String(b?.employeeName || b?.workerName || r.partyName || "-"),
          issued: 0,
          returned: 0,
          short: 0,
        };
        cur.returned += toNum(b?.returnQty ?? b?.qty ?? 0);
        cur.short += toNum(b?.shortQty ?? 0);
        row.detailMap.set(bKey, cur);
      }
    }
    const masterRows = Array.from(masterMap.values()).map((m) => {
      const pending = Math.max(0, m.issued - m.returned - m.short);
      let detailRows = Array.from(m.detailMap.values()).map((d) => ({
        ...d,
        pending: Math.max(0, d.issued - d.returned - d.short),
      }));
      const sumDetailIss = detailRows.reduce((s, d) => s + d.issued, 0);
      if (detailRows.length > 0 && sumDetailIss === 0 && m.issued > 0) {
        const totalRet = detailRows.reduce((s, d) => s + d.returned, 0);
        let remIss = Math.round(m.issued);
        detailRows = detailRows.map((d, idx) => {
          const iss =
            idx === detailRows.length - 1
              ? Math.max(0, remIss)
              : Math.min(
                  remIss,
                  Math.round(
                    (totalRet > 0 ? d.returned / totalRet : 1 / detailRows.length) *
                      m.issued
                  )
                );
          remIss = Math.max(0, remIss - iss);
          return {
            ...d,
            issued: iss,
            pending: Math.max(0, iss - d.returned - d.short),
          };
        });
      }
      if (detailRows.length === 0 && ptSizes.length > 0 && (m.issued > 0 || m.returned > 0)) {
        const totalPtSz = ptSizes.reduce(
          (acc, s) => acc + toNum(s?.qty ?? s?.orderQty ?? 0),
          0
        );
        detailRows = ptSizes.map((s) => {
          const sz = String(s?.size || s?.name || "-");
          const ratio = totalPtSz > 0 ? toNum(s?.qty ?? s?.orderQty ?? 0) / totalPtSz : 0;
          const iss = Math.round(m.issued * ratio);
          const ret = Math.round(m.returned * ratio);
          const sh = Math.round(m.short * ratio);
          return {
            size: sz,
            bundle: `${cleanLot}-${sz}`,
            employee: m.masterName,
            issued: iss,
            returned: ret,
            short: sh,
            pending: Math.max(0, iss - ret - sh),
          };
        });
      }
      return {
        masterName: m.masterName,
        processName: m.processName,
        worksite: m.worksite,
        issued: m.issued,
        returned: m.returned,
        short: m.short,
        pending,
        issuedDate: m.issuedDate,
        returnDate: m.returnDate,
        expectedDate: m.expectedDate,
        detailRows,
      };
    });

    return {
      key,
      number,
      title,
      subtitle,
      hasProcessCol,
      ordered,
      received,
      short,
      pending,
      masterRows,
    };
  };

  const preStitching = summarizeStage(
    psiRows,
    psrRows,
    2,
    "preStitching",
    "Pre-stitching",
    "Pre-stitching issue & return",
    false
  );
  const stitching = summarizeStage(
    siRows,
    srRows,
    2,
    "stitching",
    "Stitching",
    "Stitching issue & return",
    false
  );
  const preFinishing = summarizeStage(
    pfiRows,
    pfrRows,
    3,
    "preFinishing",
    "Pre-finishing",
    "Pre-finishing issue & return",
    true
  );
  const finishing = summarizeStage(
    [...fbiRows, ...fpiRows],
    frRows,
    4,
    "finishing",
    "Finishing",
    "Finishing issue & stock-in",
    true
  );

  const stockInQty = finishing.received;
  const worksiteType = coRows[0]?.worksiteType || "In House";
  let lotStatus = "In Production";
  if (stockInQty > 0 && (cuttingCut || targetQty) > 0 && stockInQty >= (cuttingCut || targetQty)) {
    lotStatus = "Completed";
  } else if (cuttingOrdered === 0 && stitching.ordered === 0 && finishing.ordered === 0) {
    lotStatus = "Pending";
  }

  return {
    summary: {
      lotNo: cleanLot,
      productSku: pt.productSku || "",
      imageUrl: pt.imageUrl || pt.variantImageUrl || "",
      refParty: pt.partyName || coRows[0]?.partyName || "-",
      color: pt.color || (pt.productSku?.split("-").pop() || "-"),
      worksiteType,
      status: lotStatus,
      targetQty,
      cutQty: cuttingCut,
      shortQty: cutShortQty,
      pendingQty: cuttingPending,
      stockInQty,
      creationDate: formatDdmmyyyy(pt.startDate || pt.createdAt),
      expDate: formatDdmmyyyy(pt.expCompletionDate),
    },
    stepper: {
      orderQty: cuttingOrdered,
      layerBatchCount: matchedLayering.length,
      layerQty,
      bundlingQty: cuttingCut,
      preStitching,
      stitching,
      preFinishing,
      finishing,
      stockInQty,
    },
    cutting: {
      ordered: cuttingOrdered,
      received: cuttingCut,
      short: cutShortQty,
      pending: cuttingPending,
      lastReturnDate: cutLastReturnDate,
      sizes: sizeLabels,
      orderSummaryRows,
      layeringRows,
      bundlingRows,
    },
    stages: [stitching, preFinishing, finishing],
  };
};
