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

function round2(v) {
  return Number(toNum(v).toFixed(2));
}

function norm(s) {
  return String(s || "").trim().toLowerCase();
}

export const getMaterialPartyStockRepo = async (userId, filters = {}) => {
  const [
    materials,
    variants,
    grnRows,
    rgrnRows,
    issueRows,
    returnRows,
    stnRows,
    cuttingReturnRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT "id", "materialName", "masterSku", "sku", "category", "issueMode", "unit", "imageUrl", "imgfileurl"
       FROM "Material"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT mv."variantSku", mv."imageUrl", mv."imgfileurl", m."masterSku", m."category", m."issueMode", m."unit"
       FROM "MaterialVariant" mv
       INNER JOIN "Material" m ON m."id" = mv."materialId"
       WHERE m."userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(COALESCE(NULLIF(i."realQty", 0), i."qty")), 0) AS "qty", MAX(i."unit") AS "unit"
       FROM "MaterialPurchaseChallanItem" i
       INNER JOIN "MaterialPurchaseChallan" c ON c."id" = i."challanId"
       WHERE c."userId" = $1 AND LOWER(COALESCE(c."challanFor", '')) LIKE '%job%'
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty"
       FROM "MaterialPurchaseDebitNoteItem" i
       INNER JOIN "MaterialPurchaseDebitNote" d ON d."id" = i."debitNoteId"
       WHERE d."userId" = $1 AND LOWER(COALESCE(d."reason", '')) LIKE '%job%'
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."issueQty"), 0) AS "qty", MAX(i."unit") AS "unit"
       FROM "MaterialIssueNoteItem" i
       INNER JOIN "MaterialIssueNote" m ON m."id" = i."minId"
       WHERE m."userId" = $1
         AND (LOWER(COALESCE(m."department", '')) LIKE '%job%' OR LOWER(COALESCE(m."refMaster", '')) LIKE '%job%')
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."returnQty"), 0) AS "qty", MAX(i."unit") AS "unit"
       FROM "MaterialReturnNoteItem" i
       INNER JOIN "MaterialReturnNote" m ON m."id" = i."mrnId"
       WHERE m."userId" = $1 AND LOWER(COALESCE(m."department", '')) LIKE '%job%'
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty"
       FROM "StockTransferItem" i
       INNER JOIN "StockTransfer" s ON s."id" = i."transferId"
       WHERE s."userId" = $1 AND LOWER(COALESCE(s."notes", '')) LIKE '%job%'
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT "lots", "returnQty", "productSku"
       FROM "CuttingReturn"
       WHERE "userId" = $1 AND LOWER(COALESCE("worksiteType", '')) LIKE '%job%'`,
      [userId]
    ),
  ]);

  const metaBySku = new Map();
  for (const m of materials) {
    const meta = {
      masterSku: String(m.masterSku || m.materialName || m.sku || "").trim(),
      category: String(m.category || "Fabric").trim() || "Fabric",
      issueMode: String(m.issueMode || "Taka").trim() || "Taka",
      unit: String(m.unit || "Mtr").trim() || "Mtr",
      imageUrl: m.imageUrl || m.imgfileurl || "",
    };
    if (m.sku) metaBySku.set(norm(m.sku), meta);
    if (m.materialName) metaBySku.set(norm(m.materialName), meta);
  }
  for (const v of variants) {
    if (!v.variantSku) continue;
    metaBySku.set(norm(v.variantSku), {
      masterSku: String(v.masterSku || v.variantSku).trim(),
      category: String(v.category || "Fabric").trim() || "Fabric",
      issueMode: String(v.issueMode || "Taka").trim() || "Taka",
      unit: String(v.unit || "Mtr").trim() || "Mtr",
      imageUrl: v.imageUrl || v.imgfileurl || "",
    });
  }

  const rowMap = new Map();
  const ensureRow = (rawSku, unitHint = "") => {
    const sku = String(rawSku || "").trim();
    const k = norm(sku);
    if (!k) return null;
    if (!rowMap.has(k)) {
      const meta = metaBySku.get(k) || {
        masterSku: sku.includes("-") ? sku.replace(/-[^-]+$/, "") : sku,
        category: "Fabric",
        issueMode: "Taka",
        unit: unitHint || "Mtr",
        imageUrl: "",
      };
      rowMap.set(k, {
        sku,
        masterSku: meta.masterSku,
        category: meta.category,
        issueMode: meta.issueMode,
        unit: unitHint || meta.unit || "Mtr",
        imageUrl: meta.imageUrl,
        grnQty: 0,
        rgrnQty: 0,
        issueQty: 0,
        returnQty: 0,
        stnQty: 0,
        rstnQty: 0,
        cuttingReturnQty: 0,
        currentStock: 0,
      });
    }
    return rowMap.get(k);
  };

  for (const r of grnRows) {
    const row = ensureRow(r.sku, r.unit);
    if (row) row.grnQty = round2(row.grnQty + toNum(r.qty));
  }
  for (const r of rgrnRows) {
    const row = ensureRow(r.sku);
    if (row) row.rgrnQty = round2(row.rgrnQty + toNum(r.qty));
  }
  for (const r of issueRows) {
    const row = ensureRow(r.sku, r.unit);
    if (row) row.issueQty = round2(row.issueQty + toNum(r.qty));
  }
  for (const r of returnRows) {
    const row = ensureRow(r.sku, r.unit);
    if (row) row.returnQty = round2(row.returnQty + toNum(r.qty));
  }
  for (const r of stnRows) {
    const row = ensureRow(r.sku);
    if (row) row.stnQty = round2(row.stnQty + toNum(r.qty));
  }
  for (const cr of cuttingReturnRows) {
    let lots = cr.lots;
    if (typeof lots === "string") {
      try {
        lots = JSON.parse(lots);
      } catch {
        lots = [];
      }
    }
    if (Array.isArray(lots) && lots.length > 0) {
      for (const l of lots) {
        const sku = l?.materialSku || l?.sku || cr.productSku;
        const row = ensureRow(sku, l?.unit || "");
        if (row) row.cuttingReturnQty = round2(row.cuttingReturnQty + toNum(l?.returnQty ?? l?.qty));
      }
    } else if (cr.productSku && toNum(cr.returnQty) > 0) {
      const row = ensureRow(cr.productSku);
      if (row) row.cuttingReturnQty = round2(row.cuttingReturnQty + toNum(cr.returnQty));
    }
  }

  let rows = Array.from(rowMap.values()).map((r) => ({
    ...r,
    currentStock: round2(
      r.grnQty - r.rgrnQty - r.issueQty + r.returnQty - r.stnQty + r.rstnQty + r.cuttingReturnQty
    ),
  }));

  const fSku = norm(filters.materialSku);
  const fGlobal = norm(filters.globalSearch);
  if (fSku) {
    rows = rows.filter((r) => norm(r.sku).includes(fSku) || norm(r.masterSku).includes(fSku));
  }
  if (fGlobal) {
    rows = rows.filter((r) =>
      [r.sku, r.masterSku, r.category, r.issueMode, r.unit].some((v) => norm(v).includes(fGlobal))
    );
  }

  rows.sort((a, b) => a.sku.localeCompare(b.sku));

  const totals = {
    count: rows.length,
    totalGrn: round2(rows.reduce((s, r) => s + r.grnQty, 0)),
    totalRgrn: round2(rows.reduce((s, r) => s + r.rgrnQty, 0)),
    totalIssue: round2(rows.reduce((s, r) => s + r.issueQty, 0)),
    totalReturn: round2(rows.reduce((s, r) => s + r.returnQty, 0)),
    totalStn: round2(rows.reduce((s, r) => s + r.stnQty, 0)),
    totalRstn: round2(rows.reduce((s, r) => s + r.rstnQty, 0)),
    totalCuttingReturn: round2(rows.reduce((s, r) => s + r.cuttingReturnQty, 0)),
    totalStock: round2(rows.reduce((s, r) => s + r.currentStock, 0)),
  };

  return { rows, totals };
};
