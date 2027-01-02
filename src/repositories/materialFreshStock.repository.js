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

function norm(s) {
  return String(s || "").trim().toLowerCase();
}

function extractColorFromSku(sku, fallbackColor = "") {
  if (fallbackColor) return fallbackColor;
  const parts = String(sku || "").split("-").filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "5XL", "FREE"].includes(last.toUpperCase())) {
      return parts.length >= 3 ? parts[parts.length - 2] : "N/A";
    }
    return last;
  }
  return "N/A";
}

let tableEnsured = false;

export async function ensureMaterialFreshStockTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MaterialFreshStock" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "materialId" TEXT,
      "variantId" TEXT,
      "sku" TEXT NOT NULL,
      "masterSku" TEXT,
      "mainMaterial" TEXT,
      "category" TEXT,
      "subCategory" TEXT,
      "manufacturingGroup" TEXT,
      "purchaseType" TEXT,
      "color" TEXT,
      "unit" TEXT DEFAULT 'Pcs',
      "imageUrl" TEXT,
      "opStock" DOUBLE PRECISION DEFAULT 0,
      "purQty" DOUBLE PRECISION DEFAULT 0,
      "grnQty" DOUBLE PRECISION DEFAULT 0,
      "dnQty" DOUBLE PRECISION DEFAULT 0,
      "issueQty" DOUBLE PRECISION DEFAULT 0,
      "returnQty" DOUBLE PRECISION DEFAULT 0,
      "stnQty" DOUBLE PRECISION DEFAULT 0,
      "rstnQty" DOUBLE PRECISION DEFAULT 0,
      "pjwQty" DOUBLE PRECISION DEFAULT 0,
      "mpQty" DOUBLE PRECISION DEFAULT 0,
      "cuttingReturnQty" DOUBLE PRECISION DEFAULT 0,
      "salesQty" DOUBLE PRECISION DEFAULT 0,
      "cnQty" DOUBLE PRECISION DEFAULT 0,
      "currentStock" DOUBLE PRECISION DEFAULT 0,
      "rate" DOUBLE PRECISION DEFAULT 0,
      "amount" DOUBLE PRECISION DEFAULT 0,
      "reorderLevelStock" DOUBLE PRECISION DEFAULT 0,
      "hasPlanning" BOOLEAN DEFAULT FALSE,
      "updatedAt" TIMESTAMP DEFAULT NOW(),
      UNIQUE ("userId", "sku")
    )
  `);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "MaterialFreshStock" ADD COLUMN IF NOT EXISTS "reorderLevelStock" DOUBLE PRECISION DEFAULT 0`
  );
  tableEnsured = true;
}

export const syncMaterialFreshStockRepo = async (userId) => {
  await ensureMaterialFreshStockTable();

  const [
    materials,
    variants,
    openingRows,
    purInvRows,
    grnRows,
    dnRows,
    issueRows,
    returnRows,
    stnRows,
    pjwRows,
    mpRows,
    clrRows,
    planRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT "id", "materialName", "masterSku", "sku", "category", "subCategory", "unit",
              "materialCost", "openingStock", "reorderLevelStock", "imageUrl", "imgfileurl",
              "manufacturingGroup", "purchaseType", "forUse", "colors"
       FROM "Material"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT mv."id", mv."variantSku", mv."imageUrl", mv."imgfileurl", mv."materialId"
       FROM "MaterialVariant" mv
       INNER JOIN "Material" m ON m."id" = mv."materialId"
       WHERE m."userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "sku", COALESCE(SUM("openingStock"), 0) AS "qty", COALESCE(MAX("rate"), 0) AS "rate"
       FROM "MaterialOpeningStock"
       WHERE "userId" = $1
       GROUP BY "sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty", COALESCE(MAX(i."rate"), 0) AS "rate"
       FROM "MaterialPurchaseInvoiceItem" i
       INNER JOIN "MaterialPurchaseInvoice" p ON p."id" = i."invoiceId"
       WHERE p."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty", COALESCE(MAX(i."rate"), 0) AS "rate"
       FROM "MaterialPurchaseChallanItem" i
       INNER JOIN "MaterialPurchaseChallan" c ON c."id" = i."challanId"
       WHERE c."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty"
       FROM "MaterialPurchaseDebitNoteItem" i
       INNER JOIN "MaterialPurchaseDebitNote" d ON d."id" = i."debitNoteId"
       WHERE d."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."issueQty"), 0) AS "qty"
       FROM "MaterialIssueNoteItem" i
       INNER JOIN "MaterialIssueNote" m ON m."id" = i."minId"
       WHERE m."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."returnQty"), 0) AS "qty"
       FROM "MaterialReturnNoteItem" i
       INNER JOIN "MaterialReturnNote" m ON m."id" = i."mrnId"
       WHERE m."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT i."sku", COALESCE(SUM(i."qty"), 0) AS "qty"
       FROM "StockTransferItem" i
       INNER JOIN "StockTransfer" s ON s."id" = i."transferId"
       WHERE s."userId" = $1
       GROUP BY i."sku"`,
      [userId]
    ),
    safeQuery(
      `SELECT "materialSku" AS "sku", COALESCE(SUM("issueQty"), 0) AS "qty"
       FROM "OutSideJobWorkOrder"
       WHERE "userId" = $1 AND COALESCE("materialSku", '') <> ''
       GROUP BY "materialSku"`,
      [userId]
    ),
    safeQuery(
      `SELECT "materialSku" AS "sku", COALESCE(SUM("qty"), 0) AS "qty"
       FROM "MillProcessOrder"
       WHERE "userId" = $1 AND COALESCE("materialSku", '') <> ''
       GROUP BY "materialSku"`,
      [userId]
    ),
    safeQuery(
      `SELECT "returnMaterials"
       FROM "CuttingLayerReturn"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT r."sku"
       FROM "MaterialOrderDeskRequirement" r
       INNER JOIN "MaterialOrderDeskLot" l ON l."id" = r."lotId"
       WHERE l."userId" = $1 AND COALESCE(r."sku", '') <> ''`,
      [userId]
    ),
  ]);

  const toQtyMap = (rows) => {
    const m = new Map();
    for (const r of rows) {
      const k = norm(r.sku);
      if (!k) continue;
      m.set(k, (m.get(k) || 0) + toNum(r.qty));
    }
    return m;
  };

  const toRateMap = (rows) => {
    const m = new Map();
    for (const r of rows) {
      const k = norm(r.sku);
      if (!k) continue;
      const rate = toNum(r.rate);
      if (rate > 0) m.set(k, rate);
    }
    return m;
  };

  const opMap = toQtyMap(openingRows);
  const opRateMap = toRateMap(openingRows);
  const purMap = toQtyMap(purInvRows);
  const purRateMap = toRateMap(purInvRows);
  const grnMap = toQtyMap(grnRows);
  const grnRateMap = toRateMap(grnRows);
  const dnMap = toQtyMap(dnRows);
  const issueMap = toQtyMap(issueRows);
  const retMap = toQtyMap(returnRows);
  const stnMap = toQtyMap(stnRows);
  const pjwMap = toQtyMap(pjwRows);
  const mpMap = toQtyMap(mpRows);

  const clrRetMap = new Map();
  for (const r of clrRows) {
    let arr = r.returnMaterials;
    if (typeof arr === "string") {
      try {
        arr = JSON.parse(arr);
      } catch {
        arr = [];
      }
    }
    if (Array.isArray(arr)) {
      for (const rm of arr) {
        const k = norm(rm?.materialName || rm?.sku || rm?.materialSku);
        if (!k) continue;
        clrRetMap.set(k, (clrRetMap.get(k) || 0) + toNum(rm?.returnQty));
      }
    }
  }

  const planSet = new Set(planRows.map((p) => norm(p.sku)).filter(Boolean));

  const variantsByMat = new Map();
  for (const v of variants) {
    if (!variantsByMat.has(v.materialId)) variantsByMat.set(v.materialId, []);
    variantsByMat.get(v.materialId).push(v);
  }

  const recordsToUpsert = [];

  for (const mat of materials) {
    const matVariants = variantsByMat.get(mat.id) || [];
    const baseCategory = String(mat.category || "Fabric").trim();
    const baseSubCat = String(mat.subCategory || mat.forUse || "Taka").trim();
    const baseMaster = String(mat.masterSku || mat.materialName || mat.sku || "").trim();
    const baseMain = String(mat.materialName || mat.masterSku || "").trim();
    const baseGroup = String(mat.manufacturingGroup || "Fabric").trim();
    const basePurType = String(mat.purchaseType || "Regular Purchase").trim();
    const baseUnit = String(mat.unit || "Pcs").trim() || "Pcs";
    const baseCost = toNum(mat.materialCost);

    const targets =
      matVariants.length > 0
        ? matVariants.map((v) => ({
            variantId: v.id,
            sku: String(v.variantSku || "").trim(),
            imageUrl: v.imageUrl || v.imgfileurl || mat.imageUrl || mat.imgfileurl || "",
            opFallback: 0,
          }))
        : [
            {
              variantId: null,
              sku: String(mat.sku || mat.materialName || "").trim(),
              imageUrl: mat.imageUrl || mat.imgfileurl || "",
              opFallback: toNum(mat.openingStock),
            },
          ];

    for (const t of targets) {
      if (!t.sku) continue;
      const k = norm(t.sku);
      const opStock = opMap.get(k) ?? t.opFallback;
      const purQty = purMap.get(k) || 0;
      const grnQty = grnMap.get(k) || 0;
      const dnQty = dnMap.get(k) || 0;
      const issueQty = issueMap.get(k) || 0;
      const returnQty = retMap.get(k) || 0;
      const stnQty = stnMap.get(k) || 0;
      const rstnQty = 0;
      const pjwQty = pjwMap.get(k) || 0;
      const mpQty = mpMap.get(k) || 0;
      const cuttingReturnQty = clrRetMap.get(k) || 0;
      const salesQty = 0;
      const cnQty = 0;

      const currentStock =
        opStock +
        purQty +
        grnQty -
        dnQty -
        issueQty +
        returnQty -
        stnQty +
        rstnQty -
        pjwQty -
        mpQty +
        cuttingReturnQty -
        salesQty +
        cnQty;

      const rate = purRateMap.get(k) || grnRateMap.get(k) || opRateMap.get(k) || baseCost;
      const amount = currentStock * rate;
      const color = extractColorFromSku(t.sku);

      recordsToUpsert.push({
        id: `${userId}::${t.sku}`,
        userId,
        materialId: mat.id,
        variantId: t.variantId,
        sku: t.sku,
        masterSku: baseMaster,
        mainMaterial: baseMain,
        category: baseCategory,
        subCategory: baseSubCat,
        manufacturingGroup: baseGroup,
        purchaseType: basePurType,
        color,
        unit: baseUnit,
        imageUrl: t.imageUrl,
        opStock,
        purQty,
        grnQty,
        dnQty,
        issueQty,
        returnQty,
        stnQty,
        rstnQty,
        pjwQty,
        mpQty,
        cuttingReturnQty,
        salesQty,
        cnQty,
        currentStock,
        rate,
        amount,
        reorderLevelStock: toNum(mat.reorderLevelStock),
        hasPlanning: planSet.has(k),
      });
    }
  }

  for (const r of recordsToUpsert) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "MaterialFreshStock" (
        "id", "userId", "materialId", "variantId", "sku", "masterSku", "mainMaterial",
        "category", "subCategory", "manufacturingGroup", "purchaseType", "color", "unit", "imageUrl",
        "opStock", "purQty", "grnQty", "dnQty", "issueQty", "returnQty",
        "stnQty", "rstnQty", "pjwQty", "mpQty", "cuttingReturnQty", "salesQty", "cnQty",
        "currentStock", "rate", "amount", "reorderLevelStock", "hasPlanning", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25, $26, $27,
        $28, $29, $30, $31, $32, NOW()
      )
      ON CONFLICT ("userId", "sku") DO UPDATE SET
        "materialId" = EXCLUDED."materialId",
        "variantId" = EXCLUDED."variantId",
        "masterSku" = EXCLUDED."masterSku",
        "mainMaterial" = EXCLUDED."mainMaterial",
        "category" = EXCLUDED."category",
        "subCategory" = EXCLUDED."subCategory",
        "manufacturingGroup" = EXCLUDED."manufacturingGroup",
        "purchaseType" = EXCLUDED."purchaseType",
        "color" = EXCLUDED."color",
        "unit" = EXCLUDED."unit",
        "imageUrl" = EXCLUDED."imageUrl",
        "opStock" = EXCLUDED."opStock",
        "purQty" = EXCLUDED."purQty",
        "grnQty" = EXCLUDED."grnQty",
        "dnQty" = EXCLUDED."dnQty",
        "issueQty" = EXCLUDED."issueQty",
        "returnQty" = EXCLUDED."returnQty",
        "stnQty" = EXCLUDED."stnQty",
        "rstnQty" = EXCLUDED."rstnQty",
        "pjwQty" = EXCLUDED."pjwQty",
        "mpQty" = EXCLUDED."mpQty",
        "cuttingReturnQty" = EXCLUDED."cuttingReturnQty",
        "salesQty" = EXCLUDED."salesQty",
        "cnQty" = EXCLUDED."cnQty",
        "currentStock" = EXCLUDED."currentStock",
        "rate" = EXCLUDED."rate",
        "amount" = EXCLUDED."amount",
        "reorderLevelStock" = EXCLUDED."reorderLevelStock",
        "hasPlanning" = EXCLUDED."hasPlanning",
        "updatedAt" = NOW()`,
      r.id,
      r.userId,
      r.materialId,
      r.variantId,
      r.sku,
      r.masterSku,
      r.mainMaterial,
      r.category,
      r.subCategory,
      r.manufacturingGroup,
      r.purchaseType,
      r.color,
      r.unit,
      r.imageUrl,
      r.opStock,
      r.purQty,
      r.grnQty,
      r.dnQty,
      r.issueQty,
      r.returnQty,
      r.stnQty,
      r.rstnQty,
      r.pjwQty,
      r.mpQty,
      r.cuttingReturnQty,
      r.salesQty,
      r.cnQty,
      r.currentStock,
      r.rate,
      r.amount,
      r.reorderLevelStock,
      r.hasPlanning
    );
  }

  return recordsToUpsert.length;
};

export const getMaterialFreshStockRepo = async (userId, filters = {}) => {
  await ensureMaterialFreshStockTable();

  const countRows = await safeQuery(
    `SELECT COUNT(*)::int AS cnt FROM "MaterialFreshStock" WHERE "userId" = $1`,
    [userId]
  );
  if ((countRows[0]?.cnt || 0) === 0 || String(filters.sync || "") === "true") {
    await syncMaterialFreshStockRepo(userId);
  }

  const allRows = await prisma.$queryRawUnsafe(
    `SELECT "id", "userId", "materialId", "variantId", "sku", "masterSku", "mainMaterial",
            "category", "subCategory", "manufacturingGroup", "purchaseType", "color", "unit", "imageUrl",
            "opStock", "purQty", "grnQty", "dnQty", "issueQty", "returnQty",
            "stnQty", "rstnQty", "pjwQty", "mpQty", "cuttingReturnQty", "salesQty", "cnQty",
            "currentStock", "rate", "amount", "reorderLevelStock", "hasPlanning", "updatedAt"
     FROM "MaterialFreshStock"
     WHERE "userId" = $1
     ORDER BY "sku" ASC`,
    userId
  );

  const catSet = new Set();
  const groupSet = new Set();
  const purTypeSet = new Set();
  const mainMatSet = new Set();

  for (const r of allRows) {
    if (r.category) catSet.add(r.category);
    if (r.manufacturingGroup) groupSet.add(r.manufacturingGroup);
    if (r.purchaseType) purTypeSet.add(r.purchaseType);
    if (r.mainMaterial) mainMatSet.add(r.mainMaterial);
  }

  const fMatSku = norm(filters.materialSku);
  const fMasterSku = norm(filters.masterSku);
  const fCat = String(filters.category || "").trim();
  const fGroup = String(filters.manufacturingGroup || "").trim();
  const fPurType = String(filters.purchaseType || "").trim();
  const fStock = String(filters.stock || "").trim();
  const fMainMat = String(filters.mainMaterial || "").trim();
  const fGlobal = norm(filters.globalSearch);

  const filtered = allRows.filter((r) => {
    if (fMatSku && !norm(r.sku).includes(fMatSku)) return false;
    if (fMasterSku && !norm(r.masterSku).includes(fMasterSku)) return false;
    if (fCat && r.category !== fCat) return false;
    if (fGroup && r.manufacturingGroup !== fGroup) return false;
    if (fPurType && r.purchaseType !== fPurType) return false;
    if (fMainMat) {
      const mLower = fMainMat.toLowerCase();
      const isMain =
        norm(r.category) === "fabric" || norm(r.manufacturingGroup).includes("fabric");
      if (mLower === "yes" && !isMain) return false;
      if (mLower === "no" && isMain) return false;
      if (mLower !== "yes" && mLower !== "no" && r.mainMaterial !== fMainMat) return false;
    }
    if (fStock === "in_stock" && toNum(r.currentStock) <= 0) return false;
    if (fStock === "out_of_stock" && toNum(r.currentStock) > 0) return false;
    if (fStock === "reorder_level") {
      const rl = toNum(r.reorderLevelStock);
      const cs = toNum(r.currentStock);
      if (rl <= 0 || cs <= 0 || cs > rl) return false;
    }
    if (fGlobal) {
      const hay = `${r.sku} ${r.masterSku} ${r.category} ${r.subCategory} ${r.color} ${r.manufacturingGroup}`.toLowerCase();
      if (!hay.includes(fGlobal)) return false;
    }
    return true;
  });

  const totals = {
    count: filtered.length,
    opStock: 0,
    purQty: 0,
    grnQty: 0,
    dnQty: 0,
    issueQty: 0,
    returnQty: 0,
    stnQty: 0,
    rstnQty: 0,
    pjwQty: 0,
    mpQty: 0,
    cuttingReturnQty: 0,
    salesQty: 0,
    cnQty: 0,
    currentStock: 0,
    avgRate: 0,
    amount: 0,
  };

  let rateSum = 0;
  let rateCount = 0;
  for (const r of filtered) {
    totals.opStock += toNum(r.opStock);
    totals.purQty += toNum(r.purQty);
    totals.grnQty += toNum(r.grnQty);
    totals.dnQty += toNum(r.dnQty);
    totals.issueQty += toNum(r.issueQty);
    totals.returnQty += toNum(r.returnQty);
    totals.stnQty += toNum(r.stnQty);
    totals.rstnQty += toNum(r.rstnQty);
    totals.pjwQty += toNum(r.pjwQty);
    totals.mpQty += toNum(r.mpQty);
    totals.cuttingReturnQty += toNum(r.cuttingReturnQty);
    totals.salesQty += toNum(r.salesQty);
    totals.cnQty += toNum(r.cnQty);
    totals.currentStock += toNum(r.currentStock);
    totals.amount += toNum(r.amount);
    if (toNum(r.rate) > 0) {
      rateSum += toNum(r.rate);
      rateCount += 1;
    }
  }
  totals.avgRate = rateCount > 0 ? rateSum / rateCount : 0;

  return {
    items: filtered,
    totals,
    filterOptions: {
      categories: Array.from(catSet).sort(),
      manufacturingGroups: Array.from(groupSet).sort(),
      purchaseTypes: Array.from(purTypeSet).sort(),
      mainMaterials: Array.from(mainMatSet).sort(),
    },
  };
};

export const getMaterialRollDetailsRepo = async (userId, sku) => {
  await ensureMaterialFreshStockTable();
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) return { sku: "", unit: "Pcs", rolls: [] };

  const [stockRows, mosRows, mrnRows, minRows] = await Promise.all([
    safeQuery(
      `SELECT "sku", "unit", "currentStock" FROM "MaterialFreshStock" WHERE "userId" = $1 AND LOWER("sku") = LOWER($2) LIMIT 1`,
      [userId, cleanSku]
    ),
    safeQuery(
      `SELECT "details", "unit" FROM "MaterialOpeningStock" WHERE "userId" = $1 AND LOWER("sku") = LOWER($2)`,
      [userId, cleanSku]
    ),
    safeQuery(
      `SELECT i."takaDetails", i."unit"
       FROM "MaterialReturnNoteItem" i
       INNER JOIN "MaterialReturnNote" m ON m."id" = i."mrnId"
       WHERE m."userId" = $1 AND LOWER(i."sku") = LOWER($2)`,
      [userId, cleanSku]
    ),
    safeQuery(
      `SELECT i."takaDetails", i."unit"
       FROM "MaterialIssueNoteItem" i
       INNER JOIN "MaterialIssueNote" m ON m."id" = i."minId"
       WHERE m."userId" = $1 AND LOWER(i."sku") = LOWER($2)`,
      [userId, cleanSku]
    ),
  ]);

  const stockRow = stockRows[0] || { sku: cleanSku, unit: "Pcs", currentStock: 0 };
  const unit = String(stockRow.unit || "Pcs").trim() || "Pcs";
  const currentStock = toNum(stockRow.currentStock);

  const rollMap = new Map();
  const addDetailArr = (raw, deltaSign = 1) => {
    let arr = raw;
    if (typeof arr === "string") {
      try {
        arr = JSON.parse(arr);
      } catch {
        arr = [];
      }
    }
    if (!Array.isArray(arr)) return;
    for (const d of arr) {
      const sz = toNum(d?.qty ?? d?.rollSize ?? d?.mtr ?? d?.pcs ?? d?.weight ?? 0);
      const cnt = toNum(d?.rolls ?? d?.totalRoll ?? d?.count ?? 1) || 1;
      if (sz <= 0) continue;
      rollMap.set(sz, (rollMap.get(sz) || 0) + deltaSign * cnt);
    }
  };

  for (const r of mosRows) addDetailArr(r.details, 1);
  for (const r of mrnRows) addDetailArr(r.takaDetails, 1);
  for (const r of minRows) addDetailArr(r.takaDetails, -1);

  let rolls = Array.from(rollMap.entries())
    .filter(([, count]) => count > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([sz, count], idx) => ({
      no: idx + 1,
      rollSize: `${sz} ${unit}`,
      totalRoll: count,
    }));

  if (rolls.length === 0 && currentStock > 0) {
    rolls = [
      {
        no: 1,
        rollSize: `${currentStock} ${unit}`,
        totalRoll: 1,
      },
    ];
  }

  return {
    sku: stockRow.sku || cleanSku,
    unit,
    currentStock,
    rolls,
  };
};

export const getMaterialPlanningRepo = async (userId, sku) => {
  await ensureMaterialFreshStockTable();
  const cleanSku = String(sku || "").trim();
  if (!cleanSku) {
    const err = new Error("SKU is required");
    err.statusCode = 400;
    throw err;
  }

  const [stockRows, deskRows, productRows] = await Promise.all([
    safeQuery(
      `SELECT "sku", "masterSku", "category", "subCategory", "manufacturingGroup", "unit", "imageUrl", "currentStock"
       FROM "MaterialFreshStock"
       WHERE "userId" = $1 AND LOWER("sku") = LOWER($2)
       LIMIT 1`,
      [userId, cleanSku]
    ),
    safeQuery(
      `SELECT l."id" AS "lotId", l."lotNo", l."productSku", l."masterSku", l."quantity",
              r."sku" AS "materialSku", r."requiredQty", r."category", r."unit"
       FROM "MaterialOrderDeskLot" l
       INNER JOIN "MaterialOrderDeskRequirement" r ON r."lotId" = l."id"
       WHERE l."userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "sku", "masterSku", "sizeList"
       FROM "Product"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC
       LIMIT 20`,
      [userId]
    ),
  ]);

  const stock = stockRows[0] || {
    sku: cleanSku,
    masterSku: cleanSku,
    category: "Fabric",
    subCategory: "",
    manufacturingGroup: "Fabric",
    unit: "Pcs",
    imageUrl: "",
    currentStock: 0,
  };

  const productMap = new Map();
  for (const p of productRows) {
    const ps = String(p.sku || "").trim();
    if (!ps) continue;
    const sizes = String(p.sizeList || "XS, S, M, L, XL")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    productMap.set(norm(ps), {
      productSku: ps,
      masterSku: String(p.masterSku || ps).trim(),
      sizes: sizes.length ? sizes : ["XS", "S", "M", "L", "XL"],
    });
  }

  // Group desk rows by productSku to extract matching products & other fabrics
  const matchedProducts = new Map();
  const lotIdsForMaterial = new Set(
    deskRows
      .filter((d) => norm(d.materialSku) === norm(cleanSku))
      .map((d) => d.lotId)
  );

  for (const d of deskRows) {
    if (!lotIdsForMaterial.has(d.lotId)) continue;
    const pSku = String(d.productSku || "").trim();
    if (!pSku) continue;
    if (!matchedProducts.has(pSku)) {
      const meta = productMap.get(norm(pSku)) || {
        productSku: pSku,
        masterSku: String(d.masterSku || pSku).trim(),
        sizes: ["XS", "S", "M", "L", "XL"],
      };
      const qty = toNum(d.quantity) || 1;
      const req = toNum(d.requiredQty) || 0;
      const avgCons = req > 0 && qty > 0 ? Number((req / qty).toFixed(2)) : 0.44;
      matchedProducts.set(pSku, {
        productSku: pSku,
        masterSku: meta.masterSku,
        avgCons,
        sizes: meta.sizes,
        otherFabrics: [],
      });
    }
    if (norm(d.materialSku) !== norm(cleanSku)) {
      const entry = matchedProducts.get(pSku);
      const qty = toNum(d.quantity) || 1;
      const req = toNum(d.requiredQty) || 0;
      entry.otherFabrics.push({
        sku: d.materialSku,
        category: d.category || "Fabric",
        unit: d.unit || "Pcs",
        avgCons: req > 0 && qty > 0 ? Number((req / qty).toFixed(2)) : 0.25,
      });
    }
  }

  // Fallback if no OrderDesk rows matched yet: show top products from Product table
  const products =
    matchedProducts.size > 0
      ? Array.from(matchedProducts.values())
      : Array.from(productMap.values())
          .slice(0, 5)
          .map((p) => ({
            productSku: p.productSku,
            masterSku: p.masterSku,
            avgCons: 0.44,
            sizes: p.sizes,
            otherFabrics: [],
          }));

  return {
    material: {
      sku: stock.sku,
      masterSku: stock.masterSku || stock.sku,
      category: stock.category || "Fabric",
      manufacturingGroup: stock.manufacturingGroup || "Fabric",
      unit: stock.unit || "Pcs",
      imageUrl: stock.imageUrl || "",
      currentStock: toNum(stock.currentStock),
    },
    products,
  };
};
