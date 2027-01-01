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

function normKey(s) {
  return String(s || "").trim().toLowerCase();
}

export const getCuttingBalanceFabricsRepo = async (userId, filters = {}) => {
  const [minRows, minItemRows, mrnRows, mrnItemRows, clrRows, coRows, crRows, ptRows] =
    await Promise.all([
      safeQuery(
        `SELECT "id", "minNo", "department", "issueDate", "lotDetails", "totalIssueQty"
         FROM "MaterialIssueNote"
         WHERE "userId" = $1
         ORDER BY "issueDate" DESC, "createdAt" DESC`,
        [userId]
      ),
      safeQuery(
        `SELECT i."minId", i."sku", i."materialName", i."unit", COALESCE(i."issueQty", 0) AS "issueQty"
         FROM "MaterialIssueNoteItem" i
         INNER JOIN "MaterialIssueNote" m ON m."id" = i."minId"
         WHERE m."userId" = $1`,
        [userId]
      ),
      safeQuery(
        `SELECT "id", "mrnNo", "department", "returnDate", "lotDetails", "totalReturnQty"
         FROM "MaterialReturnNote"
         WHERE "userId" = $1`,
        [userId]
      ),
      safeQuery(
        `SELECT i."mrnId", i."sku", i."materialName", i."unit", COALESCE(i."returnQty", 0) AS "returnQty"
         FROM "MaterialReturnNoteItem" i
         INNER JOIN "MaterialReturnNote" m ON m."id" = i."mrnId"
         WHERE m."userId" = $1`,
        [userId]
      ),
      safeQuery(
        `SELECT "id", "cplrNo", "lotNo", "lots", "layerDetails", "returnMaterials"
         FROM "CuttingLayerReturn"
         WHERE "userId" = $1
         ORDER BY "entryDate" DESC, "createdAt" DESC`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", COALESCE(SUM("orderQty"), 0) AS "orderQty", COALESCE(SUM("cutQty"), 0) AS "cutQty"
         FROM "CuttingOrder"
         WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''
         GROUP BY "lotNo", "productSku"`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "lots", COALESCE("returnQty", 0) AS "returnQty"
         FROM "CuttingReturn"
         WHERE "userId" = $1`,
        [userId]
      ),
      safeQuery(
        `SELECT DISTINCT ON ("lotNo") "lotNo", "productSku", COALESCE("totalQty", 0) AS "targetQty"
         FROM "ProductionTarget"
         WHERE "userId" = $1 AND COALESCE("lotNo", '') <> ''`,
        [userId]
      ),
    ]);

  // Index MIN items by minId & MRN items by mrnId
  const minItemsByMinId = new Map();
  for (const item of minItemRows) {
    if (!minItemsByMinId.has(item.minId)) minItemsByMinId.set(item.minId, []);
    minItemsByMinId.get(item.minId).push(item);
  }

  const mrnItemsByMrnId = new Map();
  for (const item of mrnItemRows) {
    if (!mrnItemsByMrnId.has(item.mrnId)) mrnItemsByMrnId.set(item.mrnId, []);
    mrnItemsByMrnId.get(item.mrnId).push(item);
  }

  // Build lot metadata map: lotNo -> { productSku, cutQty, cutPcs }
  const lotMetaMap = new Map();
  for (const pt of ptRows) {
    lotMetaMap.set(pt.lotNo, {
      productSku: pt.productSku || "",
      cutQty: toNum(pt.targetQty),
      cutPcs: 0,
    });
  }
  for (const co of coRows) {
    const cur = lotMetaMap.get(co.lotNo) || { productSku: co.productSku || "", cutQty: 0, cutPcs: 0 };
    if (co.productSku && !cur.productSku) cur.productSku = co.productSku;
    cur.cutQty = Math.max(cur.cutQty, toNum(co.orderQty));
    cur.cutPcs = Math.max(cur.cutPcs, toNum(co.cutQty));
    lotMetaMap.set(co.lotNo, cur);
  }
  for (const cr of crRows) {
    const lotsArr = parseJsonArr(cr.lots);
    if (lotsArr.length > 0) {
      for (const l of lotsArr) {
        const ln = String(l?.lotNo || "").trim();
        if (!ln) continue;
        const cur = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
        cur.cutPcs = Math.max(cur.cutPcs, toNum(l?.returnQty ?? l?.qty ?? 0));
        lotMetaMap.set(ln, cur);
      }
    } else if (cr.lotNo) {
      const cur = lotMetaMap.get(cr.lotNo) || { productSku: "", cutQty: 0, cutPcs: 0 };
      cur.cutPcs = Math.max(cur.cutPcs, toNum(cr.returnQty));
      lotMetaMap.set(cr.lotNo, cur);
    }
  }
  for (const clr of clrRows) {
    for (const l of parseJsonArr(clr.lots)) {
      const ln = String(l?.lotNo || "").trim();
      if (!ln) continue;
      const cur = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
      if (l?.productSku && !cur.productSku) cur.productSku = String(l.productSku).trim();
      lotMetaMap.set(ln, cur);
    }
    for (const d of parseJsonArr(clr.layerDetails)) {
      const ln = String(d?.lotNo || "").trim();
      if (!ln) continue;
      const cur = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
      if (d?.productSku && !cur.productSku) cur.productSku = String(d.productSku).trim();
      const pcs = toNum(d?.totalPcs);
      if (pcs > cur.cutPcs) cur.cutPcs = pcs;
      lotMetaMap.set(ln, cur);
    }
  }

  // Index return qty from MaterialReturnNote + MaterialReturnNoteItem by (lotNo, normKey(mat))
  const returnMap = new Map();
  for (const mrn of mrnRows) {
    const lotDetails = parseJsonArr(mrn.lotDetails);
    const mrnItems = mrnItemsByMrnId.get(mrn.id) || [];

    if (mrnItems.length > 0 && lotDetails.length > 0) {
      const perLotDiv = lotDetails.length;
      for (const item of mrnItems) {
        const mat = String(item?.sku || item?.materialName || "").trim();
        if (!mat) continue;
        const retPerLot = toNum(item.returnQty) / perLotDiv;
        for (const ld of lotDetails) {
          const ln = String(ld?.lotNo || "").trim();
          if (!ln) continue;
          const key = `${ln}::${normKey(mat)}`;
          returnMap.set(key, (returnMap.get(key) || 0) + retPerLot);
        }
      }
    } else {
      for (const d of lotDetails) {
        const ln = String(d?.lotNo || "").trim();
        const mat = String(d?.materialSku || d?.sku || d?.fabricSku || d?.materialName || "").trim();
        if (!mat) continue;
        const key = `${ln}::${normKey(mat)}`;
        returnMap.set(key, (returnMap.get(key) || 0) + toNum(d?.returnQty ?? d?.qty ?? 0));
      }
    }
  }

  // Index used & short qty from CuttingLayerReturn by (lotNo, normKey(mat))
  const usedShortMap = new Map();
  for (const clr of clrRows) {
    const clrLot = String(clr.lotNo || "").trim();
    for (const d of parseJsonArr(clr.layerDetails)) {
      const ln = String(d?.lotNo || clrLot || "").trim();
      const mat = String(d?.materialName || d?.fabricSku || d?.materialSku || d?.sku || "").trim();
      if (!ln || !mat) continue;
      const key = `${ln}::${normKey(mat)}`;
      const cur = usedShortMap.get(key) || { used: 0, short: 0 };
      cur.used += toNum(d?.usedQty ?? d?.qty ?? 0);
      cur.short += toNum(d?.shortQty ?? 0);
      usedShortMap.set(key, cur);
    }
  }

  const allItems = [];
  const lotSet = new Set();
  const matSet = new Set();
  const coveredLotMatKeys = new Set();

  // 1. Primary source: MaterialIssueNote + MaterialIssueNoteItem (Cutting / Fabric / unset dept with lotDetails)
  for (const min of minRows) {
    const dept = String(min.department || "").trim().toLowerCase();
    if (dept && !dept.includes("cut") && !dept.includes("fabric")) continue;

    const details = parseJsonArr(min.lotDetails);
    const minItems = minItemsByMinId.get(min.id) || [];
    const lotNumbersInNote = details
      .map((d) => String(d?.lotNo || "").trim())
      .filter(Boolean);

    if (minItems.length > 0) {
      for (const item of minItems) {
        const mat = String(item?.sku || item?.materialName || "").trim();
        const iss = toNum(item?.issueQty);
        if (!mat || iss <= 0) continue;

        const unit = String(item?.unit || "Mtr").trim() || "Mtr";
        matSet.add(mat);

        const lots = lotNumbersInNote.map((ln) => {
          lotSet.add(ln);
          coveredLotMatKeys.add(`${ln}::${normKey(mat)}`);
          const meta = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
          const us = usedShortMap.get(`${ln}::${normKey(mat)}`) || { used: 0, short: 0 };
          const ret = returnMap.get(`${ln}::${normKey(mat)}`) || 0;
          return {
            lotNo: ln,
            productSku: meta.productSku,
            cutQty: meta.cutQty,
            cutPcs: meta.cutPcs,
            issuedAlloc: iss / Math.max(1, lotNumbersInNote.length),
            usedQty: us.used,
            shortQty: us.short,
            returnQty: ret,
          };
        });

        const sumUsed = lots.reduce((s, l) => s + l.usedQty, 0);
        const sumShort = lots.reduce((s, l) => s + l.shortQty, 0);
        const sumReturn = lots.reduce((s, l) => s + l.returnQty, 0);
        const balanceQty = Math.max(0, iss - sumUsed - sumShort - sumReturn);

        allItems.push({
          id: `${min.id}-${mat}-${unit}`,
          materialSku: mat,
          unit,
          issueQty: iss,
          balanceQty,
          lots,
        });
      }
      continue;
    }

    // Legacy fallback if materialSku/issueQty were stored inside lotDetails JSON
    const matGroups = new Map();
    for (const d of details) {
      const mat = String(d?.materialSku || d?.sku || d?.fabricSku || "").trim();
      const iss = toNum(d?.issueQty ?? d?.qty ?? 0);
      if (!mat || iss <= 0) continue;
      const unit = String(d?.unit || "Mtr").trim() || "Mtr";
      const ln = String(d?.lotNo || "").trim();
      const grpKey = `${mat}::${unit}`;

      if (!matGroups.has(grpKey)) {
        matGroups.set(grpKey, {
          id: `${min.id}-${mat}-${unit}`,
          materialSku: mat,
          unit,
          issueQty: 0,
          lotEntries: new Map(),
        });
      }
      const grp = matGroups.get(grpKey);
      grp.issueQty += iss;
      if (ln) {
        lotSet.add(ln);
        coveredLotMatKeys.add(`${ln}::${normKey(mat)}`);
        grp.lotEntries.set(ln, (grp.lotEntries.get(ln) || 0) + iss);
      }
      matSet.add(mat);
    }

    for (const grp of matGroups.values()) {
      const lots = Array.from(grp.lotEntries.entries()).map(([ln, issAlloc]) => {
        const meta = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
        const us = usedShortMap.get(`${ln}::${normKey(grp.materialSku)}`) || { used: 0, short: 0 };
        const ret = returnMap.get(`${ln}::${normKey(grp.materialSku)}`) || 0;
        return {
          lotNo: ln,
          productSku: meta.productSku,
          cutQty: meta.cutQty,
          cutPcs: meta.cutPcs,
          issuedAlloc: issAlloc,
          usedQty: us.used,
          shortQty: us.short,
          returnQty: ret,
        };
      });

      const sumUsed = lots.reduce((s, l) => s + l.usedQty, 0);
      const sumShort = lots.reduce((s, l) => s + l.shortQty, 0);
      const sumReturn = lots.reduce((s, l) => s + l.returnQty, 0);
      const balanceQty = Math.max(0, grp.issueQty - sumUsed - sumShort - sumReturn);

      allItems.push({
        id: grp.id,
        materialSku: grp.materialSku,
        unit: grp.unit,
        issueQty: grp.issueQty,
        balanceQty,
        lots,
      });
    }
  }

  // 2. Fallback source: CuttingLayerReturn entries whose (lotNo, material) was not covered by MaterialIssueNote
  for (const clr of clrRows) {
    const layerDetails = parseJsonArr(clr.layerDetails);
    const returnMaterials = parseJsonArr(clr.returnMaterials);

    const rmMap = new Map();
    for (const rm of returnMaterials) {
      const mat = String(rm?.materialName || rm?.fabricSku || rm?.materialSku || rm?.sku || "").trim();
      if (!mat) continue;
      rmMap.set(normKey(mat), {
        materialSku: mat,
        unit: String(rm?.unit || "Mtr").trim() || "Mtr",
        issuedQty: toNum(rm?.issuedQty),
        usedQty: toNum(rm?.usedQty),
        shortQty: toNum(rm?.shortQty),
        returnQty: toNum(rm?.returnQty),
        balanceQty: rm?.balanceQty != null ? toNum(rm.balanceQty) : null,
      });
    }

    const matGroups = new Map();
    for (const d of layerDetails) {
      const ln = String(d?.lotNo || "").trim();
      const mat = String(d?.materialName || d?.fabricSku || d?.materialSku || d?.sku || "").trim();
      if (!ln || !mat) continue;
      if (coveredLotMatKeys.has(`${ln}::${normKey(mat)}`)) continue;

      const unit = String(d?.unit || rmMap.get(normKey(mat))?.unit || "Mtr").trim() || "Mtr";
      const grpKey = `${normKey(mat)}::${unit}`;
      if (!matGroups.has(grpKey)) {
        matGroups.set(grpKey, {
          id: `clr-${clr.id}-${mat}-${unit}`,
          materialSku: mat,
          unit,
          lotMap: new Map(),
        });
      }
      const grp = matGroups.get(grpKey);
      const prev = grp.lotMap.get(ln) || { usedQty: 0, shortQty: 0, balanceQty: 0 };
      prev.usedQty += toNum(d?.usedQty ?? d?.qty ?? 0);
      prev.shortQty += toNum(d?.shortQty ?? 0);
      prev.balanceQty += toNum(d?.balanceQty ?? 0);
      grp.lotMap.set(ln, prev);
    }

    for (const grp of matGroups.values()) {
      const rm = rmMap.get(normKey(grp.materialSku));
      const lotKeys = Array.from(grp.lotMap.keys());
      const totalUsed = Array.from(grp.lotMap.values()).reduce((s, v) => s + v.usedQty, 0);
      const totalShort = Array.from(grp.lotMap.values()).reduce((s, v) => s + v.shortQty, 0);
      const totalLayerBal = Array.from(grp.lotMap.values()).reduce((s, v) => s + v.balanceQty, 0);

      const rmRet = rm ? rm.returnQty : 0;
      const issueQty = rm && rm.issuedQty > 0 ? rm.issuedQty : totalUsed + totalShort + rmRet + totalLayerBal;

      const lots = lotKeys.map((ln, idx) => {
        lotSet.add(ln);
        coveredLotMatKeys.add(`${ln}::${normKey(grp.materialSku)}`);
        const meta = lotMetaMap.get(ln) || { productSku: "", cutQty: 0, cutPcs: 0 };
        const lv = grp.lotMap.get(ln);
        const mrnRet = returnMap.get(`${ln}::${normKey(grp.materialSku)}`) || 0;
        const lotRet = mrnRet + (idx === 0 ? rmRet : 0);
        return {
          lotNo: ln,
          productSku: meta.productSku,
          cutQty: meta.cutQty,
          cutPcs: meta.cutPcs,
          issuedAlloc: issueQty / Math.max(1, lotKeys.length),
          usedQty: lv.usedQty,
          shortQty: lv.shortQty,
          returnQty: lotRet,
        };
      });

      matSet.add(grp.materialSku);
      const sumReturn = lots.reduce((s, l) => s + l.returnQty, 0);
      const balanceQty = Math.max(0, issueQty - totalUsed - totalShort - sumReturn);

      allItems.push({
        id: grp.id,
        materialSku: grp.materialSku,
        unit: grp.unit,
        issueQty,
        balanceQty,
        lots,
      });
    }
  }

  const filterLot = String(filters.lotNo || "").trim();
  const filterMat = String(filters.materialSku || "").trim();

  const filtered = allItems.filter((item) => {
    if (filterMat && item.materialSku !== filterMat) return false;
    if (filterLot && !item.lots.some((l) => l.lotNo === filterLot)) return false;
    return true;
  });

  // Group totals by unit (Mtr, Kg, Pcs, etc.)
  const unitMap = new Map();
  const ensureUnit = (u) => {
    const key = u || "Mtr";
    if (!unitMap.has(key)) {
      unitMap.set(key, {
        unit: key,
        issueQty: 0,
        usedQty: 0,
        shortQty: 0,
        returnQty: 0,
        balanceQty: 0,
      });
    }
    return unitMap.get(key);
  };

  for (const item of filtered) {
    const t = ensureUnit(item.unit);
    t.issueQty += item.issueQty;
    t.balanceQty += item.balanceQty;
    for (const l of item.lots) {
      t.usedQty += l.usedQty;
      t.shortQty += l.shortQty;
      t.returnQty += l.returnQty;
    }
  }

  return {
    items: filtered,
    totalsByUnit: Array.from(unitMap.values()),
    filterOptions: {
      lotNumbers: Array.from(lotSet).sort(),
      materials: Array.from(matSet).sort(),
    },
  };
};
