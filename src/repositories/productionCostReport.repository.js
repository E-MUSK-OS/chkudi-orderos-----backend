import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureProductionCostReportTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ProductionCostReport" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "masterSku" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT NOT NULL DEFAULT '',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "targetQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "cutQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stockInQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "completedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "cuttingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "jobWorkCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "preStitchingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stitchingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "preFinishingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "finishingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "repairingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "otherCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "formulaCostP" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "formulaCostF" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "costPerStockInUnit" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "costPerCutUnit" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "dealerRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pnlAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "fabricCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "trimCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "processCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortPcsCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "costPerPiece" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "departmentBreakdown" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "startDate" TEXT NOT NULL DEFAULT '',
      "sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ProductionCostReport_pkey" PRIMARY KEY ("id")
    )
  `);

  const alterCols = [
    `"masterSku" TEXT NOT NULL DEFAULT ''`,
    `"worksiteType" TEXT NOT NULL DEFAULT 'In House'`,
    `"cutQty" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"stockInQty" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"cuttingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"jobWorkCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"preStitchingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"stitchingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"preFinishingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"finishingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"repairingCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"otherCost" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"formulaCostP" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"formulaCostF" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"costPerStockInUnit" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"costPerCutUnit" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"dealerRate" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"pnlAmount" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `"startDate" TEXT NOT NULL DEFAULT ''`,
    `"sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb`,
  ];
  for (const colDef of alterCols) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "ProductionCostReport" ADD COLUMN IF NOT EXISTS ${colDef}`
    );
  }

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ProductionCostReport_userId_lotNo_key"
    ON "ProductionCostReport" ("userId", "lotNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ProductionCostReport_userId_idx"
    ON "ProductionCostReport" ("userId")
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function deriveMasterSku(productSku, dbMasterSku) {
  if (dbMasterSku && String(dbMasterSku).trim()) return String(dbMasterSku).trim();
  const s = String(productSku || "").trim();
  if (!s) return "";
  const parts = s.split("-");
  if (parts.length > 2) return parts.slice(0, -1).join("-");
  return s;
}

function classifyMaterialItem(item, department) {
  const text = `${item?.category || ""} ${item?.materialType || ""} ${item?.materialName || ""} ${item?.name || ""} ${item?.unit || ""} ${department || ""}`.toLowerCase();
  if (
    text.includes("trim") ||
    text.includes("button") ||
    text.includes("zip") ||
    text.includes("thread") ||
    text.includes("label") ||
    text.includes("tag") ||
    text.includes("elastic") ||
    text.includes("lace") ||
    text.includes("pack") ||
    text.includes("poly") ||
    text.includes("box") ||
    text.includes("accessory")
  ) {
    return "trim";
  }
  return "fabric";
}

function extractInvoiceAmountForLot(rows, lotNo) {
  let total = 0;
  for (const r of rows) {
    const lots = parseJsonArray(r.lots).map((l) => String(l).trim());
    const items = parseJsonArray(r.items);
    const matchingItems = items.filter((it) => String(it?.lotNo || "").trim() === lotNo);
    if (matchingItems.length > 0) {
      for (const it of matchingItems) {
        total += Number(it?.amount || it?.netAmount || it?.total || 0);
      }
    } else if (lots.includes(lotNo)) {
      const divisor = Math.max(1, lots.length);
      total += Number(r.netAmount || r.grossAmount || 0) / divisor;
    }
  }
  return total;
}

async function computeAndStoreLotCost(userId, lotNo) {
  const cleanLot = String(lotNo || "").trim();
  if (!cleanLot) return null;

  const [
    ptRows,
    miRows,
    coRows,
    crRows,
    psInvRows,
    sInvRows,
    pfInvRows,
    fInvRows,
    srRows,
    pfrRows,
    frRows,
    repPenRows,
    jwRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT pt."lotNo", pt."productSku", pt."imageUrl", pt."totalQty",
              COALESCE(TO_CHAR(pt."startDate", 'YYYY-MM-DD'), '') AS "startDate",
              COALESCE(pt."sizeDetails", '[]'::jsonb) AS "sizeDetails",
              COALESCE(p."masterSku", '') AS "dbMasterSku",
              COALESCE(p."productCost", 0) AS "productCost",
              COALESCE(p."dealerRate", 0) AS "dealerRate"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p
         ON (p."sku" = pt."productSku" OR p."masterSku" = pt."productSku")
       WHERE pt."userId" = $1 AND pt."lotNo" = $2
       LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "department", "items", "totalAmount"
       FROM "MaterialIssueOrder" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(MAX("worksiteType"), 'In House') AS "worksiteType",
              COALESCE(SUM("orderQty"), 0) AS "orderQty",
              COALESCE(SUM("cutQty"), 0) AS "cutQty",
              COALESCE(SUM("totalAmount"), 0) AS "totalAmount"
       FROM "CuttingOrder" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "returnQty"
       FROM "CuttingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT "lots", "items", "grossAmount", "netAmount"
       FROM "PreStitchingInvoice" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lots", "items", "grossAmount", "netAmount"
       FROM "StitchingInvoice" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lots", "items", "grossAmount", "netAmount"
       FROM "PreFinishingInvoice" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT "lots", "items", "grossAmount", "netAmount"
       FROM "FinishingInvoice" WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "returnQty", COALESCE(SUM("shortQty"), 0) AS "shortQty"
       FROM "StitchingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "returnQty", COALESCE(SUM("shortQty"), 0) AS "shortQty"
       FROM "PreFinishingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "returnQty", COALESCE(SUM("shortQty"), 0) AS "shortQty"
       FROM "FinishingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("amount"), 0) AS "penaltyAmount"
       FROM "RepairingPenalty" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("totalAmount"), 0) AS "jwAmount"
       FROM "OutSideJobWorkOrder" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
  ]);

  const pt = ptRows[0] || {};
  const productSku = String(pt.productSku || "");
  const masterSku = deriveMasterSku(productSku, pt.dbMasterSku);
  const worksiteType = String(coRows[0]?.worksiteType || "In House");
  const targetQty = Number(pt.totalQty || coRows[0]?.orderQty || 0);
  const cutQty = Number(crRows[0]?.returnQty || coRows[0]?.cutQty || 0);
  const finishingReturnQty = Number(frRows[0]?.returnQty || 0);
  const preFinishingReturnQty = Number(pfrRows[0]?.returnQty || 0);
  const stitchingReturnQty = Number(srRows[0]?.returnQty || 0);
  const stockInQty = finishingReturnQty || preFinishingReturnQty || stitchingReturnQty || cutQty;
  const completedQty = stockInQty;

  const makeDept = (department) => ({
    department,
    fabricCost: 0,
    trimCost: 0,
    processCost: 0,
    shortQty: 0,
    shortPcsCost: 0,
    fabricItems: [],
    trimItems: [],
    processItems: [],
    shortageItems: [],
  });

  const deptMap = {
    Cutting: makeDept("Cutting"),
    "Job Work": makeDept("Job Work"),
    "Pre Stitching": makeDept("Pre Stitching"),
    Stitching: makeDept("Stitching"),
    "Pre Finishing": makeDept("Pre Finishing"),
    Finishing: makeDept("Finishing"),
    Repairing: makeDept("Repairing"),
    Other: makeDept("Other"),
  };

  for (const mi of miRows) {
    const deptRaw = String(mi.department || "").toLowerCase();
    let deptKey = "Cutting";
    if (deptRaw.includes("job")) deptKey = "Job Work";
    else if (deptRaw.includes("pre") && deptRaw.includes("stitch")) deptKey = "Pre Stitching";
    else if (deptRaw.includes("stitch")) deptKey = "Stitching";
    else if (deptRaw.includes("pre") && deptRaw.includes("finish")) deptKey = "Pre Finishing";
    else if (deptRaw.includes("finish")) deptKey = "Finishing";
    else if (deptRaw.includes("repair")) deptKey = "Repairing";
    else if (!deptRaw.includes("cut") && deptRaw !== "") deptKey = "Other";

    const items = parseJsonArray(mi.items);
    if (items.length > 0) {
      for (const it of items) {
        const qty = Number(it?.qty || it?.issueQty || 0);
        const rate = Number(it?.rate || 0);
        const amt = Number(it?.amount || it?.totalAmount || qty * rate || 0);
        const kind = classifyMaterialItem(it, mi.department);
        const rowItem = {
          sku: String(it?.materialSku || it?.sku || it?.materialName || it?.name || "Material"),
          processName: String(it?.processName || mi.department || "-"),
          qty: round2(qty),
          unit: String(it?.unit || "MTR"),
          rate: round2(rate || (qty > 0 ? amt / qty : 0)),
          totalCost: round2(amt),
        };
        if (kind === "trim") {
          deptMap[deptKey].trimCost += amt;
          deptMap[deptKey].trimItems.push(rowItem);
        } else {
          deptMap[deptKey].fabricCost += amt;
          deptMap[deptKey].fabricItems.push(rowItem);
        }
      }
    } else if (Number(mi.totalAmount || 0) > 0) {
      const amt = Number(mi.totalAmount || 0);
      deptMap[deptKey].fabricCost += amt;
      deptMap[deptKey].fabricItems.push({
        sku: String(mi.department || "Material"),
        processName: String(mi.department || "-"),
        qty: 1,
        unit: "LOT",
        rate: round2(amt),
        totalCost: round2(amt),
      });
    }
  }

  const cuttingProcAmt = Number(coRows[0]?.totalAmount || 0);
  deptMap.Cutting.processCost += cuttingProcAmt;
  if (cuttingProcAmt > 0) {
    deptMap.Cutting.processItems.push({
      processName: "Cutting",
      qty: cutQty || targetQty,
      rate: round2((cutQty || targetQty) > 0 ? cuttingProcAmt / (cutQty || targetQty) : cuttingProcAmt),
      totalCost: round2(cuttingProcAmt),
    });
  }

  const jwProcAmt = Number(jwRows[0]?.jwAmount || 0);
  deptMap["Job Work"].processCost += jwProcAmt;
  if (jwProcAmt > 0) {
    deptMap["Job Work"].processItems.push({
      processName: "Job Work",
      qty: cutQty || targetQty,
      rate: round2((cutQty || targetQty) > 0 ? jwProcAmt / (cutQty || targetQty) : jwProcAmt),
      totalCost: round2(jwProcAmt),
    });
  }

  const psProcAmt = extractInvoiceAmountForLot(psInvRows, cleanLot);
  deptMap["Pre Stitching"].processCost += psProcAmt;
  if (psProcAmt > 0) {
    deptMap["Pre Stitching"].processItems.push({
      processName: "Pre Stitching",
      qty: stockInQty || targetQty,
      rate: round2((stockInQty || targetQty) > 0 ? psProcAmt / (stockInQty || targetQty) : psProcAmt),
      totalCost: round2(psProcAmt),
    });
  }

  const sProcAmt = extractInvoiceAmountForLot(sInvRows, cleanLot);
  deptMap.Stitching.processCost += sProcAmt;
  if (sProcAmt > 0) {
    deptMap.Stitching.processItems.push({
      processName: "Stitching",
      qty: stitchingReturnQty || stockInQty || targetQty,
      rate: round2((stitchingReturnQty || stockInQty || targetQty) > 0 ? sProcAmt / (stitchingReturnQty || stockInQty || targetQty) : sProcAmt),
      totalCost: round2(sProcAmt),
    });
  }

  const pfProcAmt = extractInvoiceAmountForLot(pfInvRows, cleanLot);
  deptMap["Pre Finishing"].processCost += pfProcAmt;
  if (pfProcAmt > 0) {
    deptMap["Pre Finishing"].processItems.push({
      processName: "Pre Finishing",
      qty: preFinishingReturnQty || stockInQty || targetQty,
      rate: round2((preFinishingReturnQty || stockInQty || targetQty) > 0 ? pfProcAmt / (preFinishingReturnQty || stockInQty || targetQty) : pfProcAmt),
      totalCost: round2(pfProcAmt),
    });
  }

  const fProcAmt = extractInvoiceAmountForLot(fInvRows, cleanLot);
  deptMap.Finishing.processCost += fProcAmt;
  if (fProcAmt > 0) {
    deptMap.Finishing.processItems.push({
      processName: "Finishing",
      qty: finishingReturnQty || stockInQty || targetQty,
      rate: round2((finishingReturnQty || stockInQty || targetQty) > 0 ? fProcAmt / (finishingReturnQty || stockInQty || targetQty) : fProcAmt),
      totalCost: round2(fProcAmt),
    });
  }

  deptMap.Stitching.shortQty = Number(srRows[0]?.shortQty || 0);
  deptMap["Pre Finishing"].shortQty = Number(pfrRows[0]?.shortQty || 0);
  deptMap.Finishing.shortQty = Number(frRows[0]?.shortQty || 0);
  const repPenAmt = Number(repPenRows[0]?.penaltyAmount || 0);
  deptMap.Repairing.processCost += repPenAmt;
  if (repPenAmt > 0) {
    deptMap.Repairing.processItems.push({
      processName: "Repairing Penalty",
      qty: 1,
      rate: round2(repPenAmt),
      totalCost: round2(repPenAmt),
    });
  }

  const fabricCost = round2(Object.values(deptMap).reduce((s, d) => s + d.fabricCost, 0));
  const trimCost = round2(Object.values(deptMap).reduce((s, d) => s + d.trimCost, 0));
  const processCost = round2(Object.values(deptMap).reduce((s, d) => s + d.processCost, 0));
  const shortQty = round2(Object.values(deptMap).reduce((s, d) => s + d.shortQty, 0));

  const baseCost = fabricCost + trimCost + processCost;
  const denom = Math.max(1, targetQty || cutQty || stockInQty || 1);
  const unitEstCost = baseCost / denom;

  for (const d of Object.values(deptMap)) {
    d.shortPcsCost = round2(d.shortQty * unitEstCost);
    if (d.shortQty > 0) {
      d.shortageItems.push({
        type: "Short Pcs",
        shortQty: round2(d.shortQty),
        department: d.department,
        totalCost: d.shortPcsCost,
      });
    }
    d.fabricCost = round2(d.fabricCost);
    d.trimCost = round2(d.trimCost);
    d.processCost = round2(d.processCost);
    d.totalCost = round2(d.fabricCost + d.trimCost + d.processCost + d.shortPcsCost);
  }

  const shortPcsCost = round2(Object.values(deptMap).reduce((s, d) => s + d.shortPcsCost, 0));
  const totalCost = round2(baseCost + shortPcsCost);

  const stockDenom = stockInQty > 0 ? stockInQty : Math.max(1, targetQty);
  const cutDenom = cutQty > 0 ? cutQty : Math.max(1, targetQty);

  const cuttingCost = round2(deptMap.Cutting.totalCost / cutDenom);
  const jobWorkCost = round2(deptMap["Job Work"].totalCost / cutDenom);
  const preStitchingCost = round2(deptMap["Pre Stitching"].totalCost / cutDenom);
  const stitchingCost = round2(deptMap.Stitching.totalCost / cutDenom);
  const preFinishingCost = round2(deptMap["Pre Finishing"].totalCost / cutDenom);
  const finishingCost = round2(deptMap.Finishing.totalCost / stockDenom);
  const repairingCost = round2(deptMap.Repairing.totalCost / stockDenom);
  const otherCost = round2((deptMap.Other.totalCost + shortPcsCost) / stockDenom);

  const costPerStockInUnit = stockInQty > 0 ? round2(totalCost / stockInQty) : 0;
  const costPerCutUnit = cutQty > 0 ? round2(totalCost / cutQty) : 0;
  const costPerPiece = costPerStockInUnit || costPerCutUnit;

  const formulaCostP = round2(Number(pt.productCost || 0));
  const formulaCostF = formulaCostP;
  const dealerRate = round2(Number(pt.dealerRate || 0));
  const pnlAmount = dealerRate > 0 ? round2(dealerRate - costPerPiece) : 0;
  const departmentBreakdown = Object.values(deptMap);

  await prisma.$executeRawUnsafe(
    `INSERT INTO "ProductionCostReport" (
       "id", "userId", "lotNo", "masterSku", "productSku", "imageUrl", "worksiteType",
       "targetQty", "cutQty", "stockInQty", "completedQty", "shortQty",
       "cuttingCost", "jobWorkCost", "preStitchingCost", "stitchingCost",
       "preFinishingCost", "finishingCost", "repairingCost", "otherCost",
       "formulaCostP", "formulaCostF", "costPerStockInUnit", "costPerCutUnit",
       "dealerRate", "pnlAmount",
       "fabricCost", "trimCost", "processCost", "shortPcsCost",
       "totalCost", "costPerPiece", "departmentBreakdown", "startDate", "sizeDetails", "updatedAt"
     )
     VALUES (
       md5($1 || ':' || $2), $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10, $11,
       $12, $13, $14, $15,
       $16, $17, $18, $19,
       $20, $21, $22, $23,
       $24, $25,
       $26, $27, $28, $29,
       $30, $31, $32::jsonb, $33, $34::jsonb, CURRENT_TIMESTAMP
     )
     ON CONFLICT ("userId", "lotNo")
     DO UPDATE SET
       "masterSku" = EXCLUDED."masterSku",
       "productSku" = EXCLUDED."productSku",
       "imageUrl" = CASE WHEN EXCLUDED."imageUrl" <> '' THEN EXCLUDED."imageUrl" ELSE "ProductionCostReport"."imageUrl" END,
       "worksiteType" = EXCLUDED."worksiteType",
       "targetQty" = EXCLUDED."targetQty",
       "cutQty" = EXCLUDED."cutQty",
       "stockInQty" = EXCLUDED."stockInQty",
       "completedQty" = EXCLUDED."completedQty",
       "shortQty" = EXCLUDED."shortQty",
       "cuttingCost" = EXCLUDED."cuttingCost",
       "jobWorkCost" = EXCLUDED."jobWorkCost",
       "preStitchingCost" = EXCLUDED."preStitchingCost",
       "stitchingCost" = EXCLUDED."stitchingCost",
       "preFinishingCost" = EXCLUDED."preFinishingCost",
       "finishingCost" = EXCLUDED."finishingCost",
       "repairingCost" = EXCLUDED."repairingCost",
       "otherCost" = EXCLUDED."otherCost",
       "formulaCostP" = EXCLUDED."formulaCostP",
       "formulaCostF" = EXCLUDED."formulaCostF",
       "costPerStockInUnit" = EXCLUDED."costPerStockInUnit",
       "costPerCutUnit" = EXCLUDED."costPerCutUnit",
       "dealerRate" = EXCLUDED."dealerRate",
       "pnlAmount" = EXCLUDED."pnlAmount",
       "fabricCost" = EXCLUDED."fabricCost",
       "trimCost" = EXCLUDED."trimCost",
       "processCost" = EXCLUDED."processCost",
       "shortPcsCost" = EXCLUDED."shortPcsCost",
       "totalCost" = EXCLUDED."totalCost",
       "costPerPiece" = EXCLUDED."costPerPiece",
       "departmentBreakdown" = EXCLUDED."departmentBreakdown",
       "startDate" = EXCLUDED."startDate",
       "sizeDetails" = EXCLUDED."sizeDetails",
       "updatedAt" = CURRENT_TIMESTAMP`,
    userId,
    cleanLot,
    masterSku,
    productSku,
    String(pt.imageUrl || ""),
    worksiteType,
    targetQty,
    cutQty,
    stockInQty,
    completedQty,
    shortQty,
    cuttingCost,
    jobWorkCost,
    preStitchingCost,
    stitchingCost,
    preFinishingCost,
    finishingCost,
    repairingCost,
    otherCost,
    formulaCostP,
    formulaCostF,
    costPerStockInUnit,
    costPerCutUnit,
    dealerRate,
    pnlAmount,
    fabricCost,
    trimCost,
    processCost,
    shortPcsCost,
    totalCost,
    costPerPiece,
    JSON.stringify(departmentBreakdown),
    String(pt.startDate || ""),
    JSON.stringify(parseJsonArray(pt.sizeDetails))
  );

  const saved = await safeQuery(
    `SELECT * FROM "ProductionCostReport" WHERE "userId" = $1 AND "lotNo" = $2 LIMIT 1`,
    [userId, cleanLot]
  );
  return saved[0] || null;
}

export const getCostReportOptionsRepo = async (userId) => {
  await ensureProductionCostReportTable();
  const [lotRows, skuRows, setSkuRows, setMakingRows] = await Promise.all([
    safeQuery(
      `SELECT DISTINCT pt."lotNo",
              pt."productSku",
              COALESCE(p."masterSku", '') AS "dbMasterSku",
              COALESCE(pt."totalQty", 0) AS "targetQty"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p ON (p."sku" = pt."productSku" OR p."masterSku" = pt."productSku")
       WHERE pt."userId" = $1 AND COALESCE(pt."lotNo", '') <> ''
       ORDER BY pt."lotNo" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT pt."productSku",
              COALESCE(MAX(p."masterSku"), '') AS "dbMasterSku",
              COUNT(DISTINCT pt."lotNo")::int AS "lotCount",
              COALESCE(SUM(pt."totalQty"), 0) AS "totalQty"
       FROM "ProductionTarget" pt
       LEFT JOIN "Product" p ON (p."sku" = pt."productSku" OR p."masterSku" = pt."productSku")
       WHERE pt."userId" = $1 AND COALESCE(pt."productSku", '') <> ''
       GROUP BY pt."productSku"
       ORDER BY pt."productSku" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT sm."productSku",
              COALESCE(MAX(p."masterSku"), '') AS "dbMasterSku",
              COUNT(*)::int AS "batchCount",
              COALESCE(SUM(sm."setQty"), 0) AS "setQty"
       FROM "SetMaking" sm
       LEFT JOIN "Product" p ON (p."sku" = sm."productSku" OR p."masterSku" = sm."productSku")
       WHERE sm."userId" = $1 AND COALESCE(sm."productSku", '') <> ''
       GROUP BY sm."productSku"
       ORDER BY sm."productSku" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT sm."productSku", sm."childProducts", sm."setDate", sm."createdAt",
              COALESCE(p."masterSku", '') AS "dbMasterSku"
       FROM "SetMaking" sm
       LEFT JOIN "Product" p ON (p."sku" = sm."productSku" OR p."masterSku" = sm."productSku")
       WHERE sm."userId" = $1 AND COALESCE(sm."productSku", '') <> ''
       ORDER BY sm."productSku" ASC, sm."setDate" DESC, sm."createdAt" DESC`,
      [userId]
    ),
  ]);

  // Group ProductionTarget lots by productSku sorted newest-first (lotNo DESC)
  const lotsByProductSku = new Map();
  for (const r of lotRows) {
    const pSku = String(r.productSku || "").trim();
    if (!pSku) continue;
    if (!lotsByProductSku.has(pSku)) lotsByProductSku.set(pSku, []);
    lotsByProductSku.get(pSku).push(r);
  }
  for (const arr of lotsByProductSku.values()) {
    arr.sort((a, b) => String(b.lotNo).localeCompare(String(a.lotNo), undefined, { numeric: true }));
  }

  // Build Set SKU -> Child SKUs map and pair child lots into batches
  const setMetaMap = new Map();
  for (const sm of setMakingRows) {
    const setSku = String(sm.productSku || "").trim();
    if (!setSku) continue;
    if (!setMetaMap.has(setSku)) {
      setMetaMap.set(setSku, {
        setSku,
        masterSku: deriveMasterSku(setSku, sm.dbMasterSku),
        childSkus: [],
        childSet: new Set(),
      });
    }
    const meta = setMetaMap.get(setSku);
    for (const c of parseJsonArray(sm.childProducts)) {
      const cSku = String(typeof c === "string" ? c : c?.sku || c?.productSku || c?.masterSku || "").trim();
      if (cSku && !meta.childSet.has(cSku)) {
        meta.childSet.add(cSku);
        meta.childSkus.push(cSku);
      }
    }
  }

  const setLots = [];
  for (const meta of setMetaMap.values()) {
    const childArrays = meta.childSkus.map((cSku) => lotsByProductSku.get(cSku) || []);
    const maxBatches = childArrays.reduce((mx, arr) => Math.max(mx, arr.length), 0);
    for (let bIdx = 0; bIdx < maxBatches; bIdx++) {
      const batchKey = `${meta.setSku}::batch::${bIdx}`;
      for (let cIdx = 0; cIdx < meta.childSkus.length; cIdx++) {
        const lotRow = childArrays[cIdx]?.[bIdx];
        if (!lotRow) continue;
        setLots.push({
          value: `${meta.setSku}::${lotRow.lotNo}::${bIdx}`,
          lotNo: lotRow.lotNo,
          label: lotRow.lotNo,
          masterSku: meta.masterSku,
          setSku: meta.setSku,
          subLabel: meta.childSkus[cIdx],
          batchKey,
          batchIndex: bIdx,
          qty: Number(lotRow.targetQty || 0),
        });
      }
    }
  }

  return {
    lots: lotRows.map((r) => ({
      value: r.lotNo,
      label: r.lotNo,
      masterSku: deriveMasterSku(r.productSku, r.dbMasterSku),
      subLabel: r.productSku || "",
      qty: Number(r.targetQty || 0),
    })),
    skus: skuRows.map((r) => ({
      value: r.productSku,
      label: r.productSku,
      masterSku: deriveMasterSku(r.productSku, r.dbMasterSku),
      subLabel: `${r.lotCount} lot${r.lotCount === 1 ? "" : "s"}`,
      qty: Number(r.totalQty || 0),
    })),
    setSkus: setSkuRows.map((r) => ({
      value: r.productSku,
      label: r.productSku,
      masterSku: deriveMasterSku(r.productSku, r.dbMasterSku),
      subLabel: `${r.batchCount} batch${r.batchCount === 1 ? "" : "es"}`,
      qty: Number(r.setQty || 0),
    })),
    setLots,
  };
};

function buildSummary(rows) {
  const totalTargetQty = round2(rows.reduce((s, r) => s + Number(r.targetQty || 0), 0));
  const totalCompletedQty = round2(rows.reduce((s, r) => s + Number(r.completedQty || 0), 0));
  const totalShortQty = round2(rows.reduce((s, r) => s + Number(r.shortQty || 0), 0));
  const totalFabricCost = round2(rows.reduce((s, r) => s + Number(r.fabricCost || 0), 0));
  const totalTrimCost = round2(rows.reduce((s, r) => s + Number(r.trimCost || 0), 0));
  const totalProcessCost = round2(rows.reduce((s, r) => s + Number(r.processCost || 0), 0));
  const totalShortPcsCost = round2(rows.reduce((s, r) => s + Number(r.shortPcsCost || 0), 0));
  const grandTotalCost = round2(rows.reduce((s, r) => s + Number(r.totalCost || 0), 0));
  const avgCostPerPiece =
    totalCompletedQty > 0
      ? round2(grandTotalCost / totalCompletedQty)
      : totalTargetQty > 0
        ? round2(grandTotalCost / totalTargetQty)
        : 0;

  return {
    totalTargetQty,
    totalCompletedQty,
    totalShortQty,
    totalFabricCost,
    totalTrimCost,
    totalProcessCost,
    totalShortPcsCost,
    grandTotalCost,
    avgCostPerPiece,
  };
}

function mapCostRow(r) {
  return {
    key: r.lotNo,
    title: r.lotNo,
    masterSku: r.masterSku || "",
    subTitle: r.productSku || "",
    imageUrl: r.imageUrl || "",
    worksiteType: r.worksiteType || "In House",
    targetQty: Number(r.targetQty || 0),
    cutQty: Number(r.cutQty || 0),
    stockInQty: Number(r.stockInQty || 0),
    completedQty: Number(r.completedQty || 0),
    shortQty: Number(r.shortQty || 0),
    cuttingCost: Number(r.cuttingCost || 0),
    jobWorkCost: Number(r.jobWorkCost || 0),
    preStitchingCost: Number(r.preStitchingCost || 0),
    stitchingCost: Number(r.stitchingCost || 0),
    preFinishingCost: Number(r.preFinishingCost || 0),
    finishingCost: Number(r.finishingCost || 0),
    repairingCost: Number(r.repairingCost || 0),
    otherCost: Number(r.otherCost || 0),
    formulaCostP: Number(r.formulaCostP || 0),
    formulaCostF: Number(r.formulaCostF || 0),
    costPerStockInUnit: Number(r.costPerStockInUnit || 0),
    costPerCutUnit: Number(r.costPerCutUnit || 0),
    dealerRate: Number(r.dealerRate || 0),
    pnlAmount: Number(r.pnlAmount || 0),
    fabricCost: Number(r.fabricCost || 0),
    trimCost: Number(r.trimCost || 0),
    processCost: Number(r.processCost || 0),
    shortPcsCost: Number(r.shortPcsCost || 0),
    totalCost: Number(r.totalCost || 0),
    costPerPiece: Number(r.costPerPiece || 0),
    startDate: r.startDate || "",
    sizeDetails: parseJsonArray(r.sizeDetails),
    departmentBreakdown: parseJsonArray(r.departmentBreakdown),
  };
}

export const getLotWiseCostReportRepo = async (userId, lotNos = []) => {
  await ensureProductionCostReportTable();
  const cleanLots = [...new Set((lotNos || []).map((l) => String(l).trim()).filter(Boolean))];
  if (cleanLots.length === 0) {
    return { items: [], summary: buildSummary([]) };
  }

  for (const lot of cleanLots) {
    await computeAndStoreLotCost(userId, lot);
  }

  const rows = await safeQuery(
    `SELECT * FROM "ProductionCostReport"
     WHERE "userId" = $1 AND "lotNo" = ANY($2::text[])
     ORDER BY "lotNo" ASC`,
    [userId, cleanLots]
  );

  const items = rows.map(mapCostRow);
  return { items, summary: buildSummary(items) };
};

export const getSkuWiseCostReportRepo = async (userId, skus = [], lots = []) => {
  await ensureProductionCostReportTable();
  const cleanSkus = [...new Set((skus || []).map((s) => String(s).trim()).filter(Boolean))];
  const cleanLots = [...new Set((lots || []).map((l) => String(l).trim()).filter(Boolean))];
  if (cleanSkus.length === 0 && cleanLots.length === 0) {
    return { items: [], summary: buildSummary([]) };
  }

  let rows = [];
  if (cleanLots.length > 0) {
    for (const lot of cleanLots) {
      await computeAndStoreLotCost(userId, lot);
    }
    rows = await safeQuery(
      `SELECT * FROM "ProductionCostReport"
       WHERE "userId" = $1 AND "lotNo" = ANY($2::text[])
       ORDER BY "productSku" ASC, "lotNo" ASC`,
      [userId, cleanLots]
    );
  } else {
    const ptLots = await safeQuery(
      `SELECT DISTINCT "lotNo", "productSku"
       FROM "ProductionTarget"
       WHERE "userId" = $1 AND "productSku" = ANY($2::text[]) AND COALESCE("lotNo", '') <> ''`,
      [userId, cleanSkus]
    );

    for (const row of ptLots) {
      await computeAndStoreLotCost(userId, row.lotNo);
    }

    rows = await safeQuery(
      `SELECT * FROM "ProductionCostReport"
       WHERE "userId" = $1 AND "productSku" = ANY($2::text[])
       ORDER BY "productSku" ASC, "lotNo" ASC`,
      [userId, cleanSkus]
    );
  }

  const bySku = new Map();
  for (const sku of cleanSkus) {
    bySku.set(sku, {
      key: sku,
      title: sku,
      masterSku: deriveMasterSku(sku, ""),
      subTitle: "0 lots",
      imageUrl: "",
      worksiteType: "In House",
      lots: [],
      targetQty: 0,
      cutQty: 0,
      stockInQty: 0,
      completedQty: 0,
      shortQty: 0,
      fabricCost: 0,
      trimCost: 0,
      processCost: 0,
      shortPcsCost: 0,
      totalCost: 0,
      formulaCostP: 0,
      formulaCostF: 0,
      dealerRate: 0,
      startDate: "",
      sizeAcc: new Map(),
      deptAcc: new Map(),
    });
  }

  for (const r of rows) {
    const skuKey = r.productSku || r.lotNo;
    if (!bySku.has(skuKey)) {
      bySku.set(skuKey, {
        key: skuKey,
        title: skuKey,
        masterSku: r.masterSku || deriveMasterSku(skuKey, ""),
        subTitle: "0 lots",
        imageUrl: r.imageUrl || "",
        worksiteType: r.worksiteType || "In House",
        lots: [],
        targetQty: 0,
        cutQty: 0,
        stockInQty: 0,
        completedQty: 0,
        shortQty: 0,
        fabricCost: 0,
        trimCost: 0,
        processCost: 0,
        shortPcsCost: 0,
        totalCost: 0,
        formulaCostP: 0,
        formulaCostF: 0,
        dealerRate: 0,
        startDate: "",
        sizeAcc: new Map(),
        deptAcc: new Map(),
      });
    }
    const entry = bySku.get(skuKey);
    if (!entry) continue;
    if (!entry.imageUrl && r.imageUrl) entry.imageUrl = r.imageUrl;
    if (r.masterSku) entry.masterSku = r.masterSku;
    if (r.formulaCostP) entry.formulaCostP = Number(r.formulaCostP);
    if (r.formulaCostF) entry.formulaCostF = Number(r.formulaCostF);
    if (r.dealerRate) entry.dealerRate = Number(r.dealerRate);
    if (r.startDate && (!entry.startDate || r.startDate < entry.startDate)) {
      entry.startDate = r.startDate;
    }
    for (const s of parseJsonArray(r.sizeDetails)) {
      const sz = String(s.size || s.name || "").trim();
      if (!sz) continue;
      const qty = Number(s.qty ?? s.targetQty ?? 0);
      entry.sizeAcc.set(sz, (entry.sizeAcc.get(sz) || 0) + qty);
    }
    entry.lots.push(r.lotNo);
    entry.targetQty += Number(r.targetQty || 0);
    entry.cutQty += Number(r.cutQty || 0);
    entry.stockInQty += Number(r.stockInQty || 0);
    entry.completedQty += Number(r.completedQty || 0);
    entry.shortQty += Number(r.shortQty || 0);
    entry.fabricCost += Number(r.fabricCost || 0);
    entry.trimCost += Number(r.trimCost || 0);
    entry.processCost += Number(r.processCost || 0);
    entry.shortPcsCost += Number(r.shortPcsCost || 0);
    entry.totalCost += Number(r.totalCost || 0);

    for (const d of parseJsonArray(r.departmentBreakdown)) {
      const cur = entry.deptAcc.get(d.department) || {
        department: d.department,
        fabricCost: 0,
        trimCost: 0,
        processCost: 0,
        shortQty: 0,
        shortPcsCost: 0,
        totalCost: 0,
        fabricItems: [],
        trimItems: [],
        processItems: [],
        shortageItems: [],
      };
      cur.fabricCost += Number(d.fabricCost || 0);
      cur.trimCost += Number(d.trimCost || 0);
      cur.processCost += Number(d.processCost || 0);
      cur.shortQty += Number(d.shortQty || 0);
      cur.shortPcsCost += Number(d.shortPcsCost || 0);
      cur.totalCost += Number(d.totalCost || 0);
      if (Array.isArray(d.fabricItems)) cur.fabricItems.push(...d.fabricItems);
      if (Array.isArray(d.trimItems)) cur.trimItems.push(...d.trimItems);
      if (Array.isArray(d.processItems)) cur.processItems.push(...d.processItems);
      if (Array.isArray(d.shortageItems)) cur.shortageItems.push(...d.shortageItems);
      entry.deptAcc.set(d.department, cur);
    }
  }

  const items = Array.from(bySku.values()).map((e) => {
    const cutDenom = e.cutQty > 0 ? e.cutQty : Math.max(1, e.targetQty);
    const stockDenom = e.stockInQty > 0 ? e.stockInQty : Math.max(1, e.targetQty);
    const getDept = (name) => Number(e.deptAcc.get(name)?.totalCost || 0);
    const costPerStockInUnit = e.stockInQty > 0 ? round2(e.totalCost / e.stockInQty) : 0;
    const costPerCutUnit = e.cutQty > 0 ? round2(e.totalCost / e.cutQty) : 0;
    const costPerPiece = costPerStockInUnit || costPerCutUnit;
    return {
      key: e.key,
      title: e.title,
      masterSku: e.masterSku,
      subTitle: `${e.lots.length} lot${e.lots.length === 1 ? "" : "s"}${e.lots.length ? ` (${e.lots.join(", ")})` : ""}`,
      imageUrl: e.imageUrl,
      worksiteType: e.worksiteType,
      targetQty: round2(e.targetQty),
      cutQty: round2(e.cutQty),
      stockInQty: round2(e.stockInQty),
      completedQty: round2(e.completedQty),
      shortQty: round2(e.shortQty),
      cuttingCost: round2(getDept("Cutting") / cutDenom),
      jobWorkCost: round2(getDept("Job Work") / cutDenom),
      preStitchingCost: round2(getDept("Pre Stitching") / cutDenom),
      stitchingCost: round2(getDept("Stitching") / cutDenom),
      preFinishingCost: round2(getDept("Pre Finishing") / cutDenom),
      finishingCost: round2(getDept("Finishing") / stockDenom),
      repairingCost: round2(getDept("Repairing") / stockDenom),
      otherCost: round2((getDept("Other") + e.shortPcsCost) / stockDenom),
      formulaCostP: round2(e.formulaCostP),
      formulaCostF: round2(e.formulaCostF),
      costPerStockInUnit,
      costPerCutUnit,
      dealerRate: round2(e.dealerRate),
      pnlAmount: e.dealerRate > 0 ? round2(e.dealerRate - costPerPiece) : 0,
      fabricCost: round2(e.fabricCost),
      trimCost: round2(e.trimCost),
      processCost: round2(e.processCost),
      shortPcsCost: round2(e.shortPcsCost),
      totalCost: round2(e.totalCost),
      costPerPiece,
      startDate: e.startDate || "",
      sizeDetails: Array.from(e.sizeAcc.entries()).map(([size, qty]) => ({ size, qty })),
      departmentBreakdown: Array.from(e.deptAcc.values()).map((d) => ({
        ...d,
        fabricCost: round2(d.fabricCost),
        trimCost: round2(d.trimCost),
        processCost: round2(d.processCost),
        shortPcsCost: round2(d.shortPcsCost),
        totalCost: round2(d.totalCost),
      })),
    };
  });

  return { items, summary: buildSummary(items) };
};

export const getSetSkuWiseCostReportRepo = async (userId, setSkus = [], setLots = []) => {
  await ensureProductionCostReportTable();
  const cleanSetLots = [...new Set((setLots || []).map((s) => String(s).trim()).filter(Boolean))];
  const cleanSetSkus = [...new Set((setSkus || []).map((s) => String(s).trim()).filter(Boolean))];

  if (cleanSetLots.length === 0 && cleanSetSkus.length === 0) {
    return { items: [], summary: buildSummary([]) };
  }

  // Group selected lots & batch indices by Set SKU when setLots is provided
  const selectedBySet = new Map();
  for (const token of cleanSetLots) {
    const parts = token.split("::");
    const setSku = String(parts[0] || "").trim();
    const lotNo = String(parts[1] || "").trim();
    const batchIdx = parts[2] !== undefined ? Number(parts[2]) : null;
    if (!setSku || !lotNo) continue;
    if (!selectedBySet.has(setSku)) {
      selectedBySet.set(setSku, { lots: new Set(), batchIndices: new Set() });
    }
    const bucket = selectedBySet.get(setSku);
    bucket.lots.add(lotNo);
    if (batchIdx !== null && !Number.isNaN(batchIdx)) bucket.batchIndices.add(batchIdx);
  }

  const targetSetSkus =
    selectedBySet.size > 0 ? Array.from(selectedBySet.keys()) : cleanSetSkus;

  const [setRows, productRows] = await Promise.all([
    safeQuery(
      `SELECT * FROM "SetMaking"
       WHERE "userId" = $1 AND "productSku" = ANY($2::text[])
       ORDER BY "productSku" ASC, "setDate" DESC, "createdAt" DESC`,
      [userId, targetSetSkus]
    ),
    safeQuery(
      `SELECT "sku", "masterSku", "dealerRate", "imageUrl", "imgfileurl"
       FROM "Product"
       WHERE "userId" = $1 AND ("sku" = ANY($2::text[]) OR "masterSku" = ANY($2::text[]))`,
      [userId, targetSetSkus]
    ),
  ]);

  const productMetaBySet = new Map();
  for (const p of productRows) {
    const key = p.sku || p.masterSku;
    if (key && !productMetaBySet.has(key)) productMetaBySet.set(key, p);
    if (p.masterSku && !productMetaBySet.has(p.masterSku)) productMetaBySet.set(p.masterSku, p);
  }

  const allSelectedLots = new Set();
  for (const b of selectedBySet.values()) {
    for (const l of b.lots) allSelectedLots.add(l);
  }

  let lotCostRows = [];
  if (allSelectedLots.size > 0) {
    for (const lot of allSelectedLots) {
      await computeAndStoreLotCost(userId, lot);
    }
    lotCostRows = await safeQuery(
      `SELECT * FROM "ProductionCostReport"
       WHERE "userId" = $1 AND "lotNo" = ANY($2::text[])`,
      [userId, Array.from(allSelectedLots)]
    );
  }
  const lotCostMap = new Map(lotCostRows.map((r) => [r.lotNo, r]));

  // Fallback child SKU report when called with setSkus only (no setLots)
  let skuCostMap = new Map();
  if (allSelectedLots.size === 0) {
    const childSkus = new Set();
    for (const r of setRows) {
      for (const c of parseJsonArray(r.childProducts)) {
        const sku = String(typeof c === "string" ? c : c?.sku || c?.productSku || c?.masterSku || "").trim();
        if (sku) childSkus.add(sku);
      }
    }
    const skuReport =
      childSkus.size > 0
        ? await getSkuWiseCostReportRepo(userId, Array.from(childSkus))
        : { items: [] };
    skuCostMap = new Map(skuReport.items.map((it) => [it.key, it]));
  }

  // Group SetMaking rows by productSku
  const setMakingBySku = new Map();
  for (const r of setRows) {
    if (!setMakingBySku.has(r.productSku)) setMakingBySku.set(r.productSku, []);
    setMakingBySku.get(r.productSku).push(r);
  }

  const bySet = new Map();
  for (const setSku of targetSetSkus) {
    const pMeta = productMetaBySet.get(setSku);
    const smList = setMakingBySku.get(setSku) || [];
    const sel = selectedBySet.get(setSku);
    const matchedSm =
      sel && sel.batchIndices.size > 0
        ? smList.filter((_, idx) => sel.batchIndices.has(idx))
        : smList;
    const activeSm = matchedSm.length > 0 ? matchedSm : smList;

    const entry = {
      key: setSku,
      title: setSku,
      masterSku: deriveMasterSku(setSku, pMeta?.masterSku || ""),
      subTitle: "0 lots",
      imageUrl: pMeta?.imageUrl || pMeta?.imgfileurl || "",
      worksiteType: "In House",
      targetQty: 0,
      cutQty: 0,
      stockInQty: 0,
      completedQty: 0,
      shortQty: 0,
      fabricCost: 0,
      trimCost: 0,
      processCost: 0,
      shortPcsCost: 0,
      totalCost: 0,
      formulaCostP: 0,
      formulaCostF: 0,
      dealerRate: Number(pMeta?.dealerRate || 0),
      startDate: "",
      sizeAcc: new Map(),
      lotCount: sel ? sel.lots.size : 0,
      childrenSet: new Set(),
      deptAcc: new Map(),
    };

    for (const sm of activeSm) {
      entry.targetQty += Number(sm.setQty || 0);
      entry.stockInQty += Number(sm.stockInQty || sm.setQty || 0);
      entry.completedQty += Number(sm.stockInQty || sm.setQty || 0);
      entry.cutQty += Number(sm.setQty || 0);
      const sd = sm.setDate ? new Date(sm.setDate).toISOString().slice(0, 10) : "";
      if (sd && (!entry.startDate || sd < entry.startDate)) entry.startDate = sd;
      for (const sz of parseJsonArray(sm.sizes)) {
        const sizeName = String(sz?.size || "").trim();
        if (!sizeName) continue;
        const qty = Number(sz?.stockInQty || sz?.setQty || 0);
        entry.sizeAcc.set(sizeName, (entry.sizeAcc.get(sizeName) || 0) + qty);
      }
    }

    if (sel && sel.lots.size > 0) {
      const formulaByChildSku = new Map();
      let childDealerSum = 0;
      const dealerSeen = new Set();
      for (const lotNo of sel.lots) {
        const r = lotCostMap.get(lotNo);
        if (!r) continue;
        if (!entry.imageUrl && r.imageUrl) entry.imageUrl = r.imageUrl;
        if (r.worksiteType) entry.worksiteType = r.worksiteType;
        entry.shortQty += Number(r.shortQty || 0);
        entry.fabricCost += Number(r.fabricCost || 0);
        entry.trimCost += Number(r.trimCost || 0);
        entry.processCost += Number(r.processCost || 0);
        entry.shortPcsCost += Number(r.shortPcsCost || 0);
        entry.totalCost += Number(r.totalCost || 0);
        const cSku = r.productSku || r.lotNo;
        if (!formulaByChildSku.has(cSku)) {
          formulaByChildSku.set(cSku, {
            p: Number(r.formulaCostP || 0),
            f: Number(r.formulaCostF || 0),
          });
        }
        if (!dealerSeen.has(cSku) && Number(r.dealerRate || 0) > 0) {
          dealerSeen.add(cSku);
          childDealerSum += Number(r.dealerRate || 0);
        }
        const rDate = r.startDate || "";
        if (rDate && (!entry.startDate || rDate < entry.startDate)) entry.startDate = rDate;

        for (const d of parseJsonArray(r.departmentBreakdown)) {
          const cur = entry.deptAcc.get(d.department) || {
            department: d.department,
            fabricCost: 0,
            trimCost: 0,
            processCost: 0,
            shortQty: 0,
            shortPcsCost: 0,
            totalCost: 0,
            fabricItems: [],
            trimItems: [],
            processItems: [],
            shortageItems: [],
          };
          cur.fabricCost += Number(d.fabricCost || 0);
          cur.trimCost += Number(d.trimCost || 0);
          cur.processCost += Number(d.processCost || 0);
          cur.shortQty += Number(d.shortQty || 0);
          cur.shortPcsCost += Number(d.shortPcsCost || 0);
          cur.totalCost += Number(d.totalCost || 0);
          if (Array.isArray(d.fabricItems)) cur.fabricItems.push(...d.fabricItems);
          if (Array.isArray(d.trimItems)) cur.trimItems.push(...d.trimItems);
          if (Array.isArray(d.processItems)) cur.processItems.push(...d.processItems);
          if (Array.isArray(d.shortageItems)) cur.shortageItems.push(...d.shortageItems);
          entry.deptAcc.set(d.department, cur);
        }
      }
      for (const fc of formulaByChildSku.values()) {
        entry.formulaCostP += fc.p;
        entry.formulaCostF += fc.f;
      }
      if (!entry.dealerRate && childDealerSum > 0) entry.dealerRate = childDealerSum;
      if (entry.targetQty === 0) {
        for (const lotNo of sel.lots) {
          const r = lotCostMap.get(lotNo);
          if (r) {
            entry.targetQty += Number(r.targetQty || 0);
            entry.stockInQty += Number(r.stockInQty || 0);
            entry.completedQty += Number(r.completedQty || 0);
            entry.cutQty += Number(r.cutQty || 0);
          }
        }
      }
    } else {
      for (const r of smList) {
        for (const c of parseJsonArray(r.childProducts)) {
          const cSku = String(typeof c === "string" ? c : c?.sku || c?.productSku || c?.masterSku || "").trim();
          if (!cSku || entry.childrenSet.has(cSku)) continue;
          entry.childrenSet.add(cSku);
          const childCost = skuCostMap.get(cSku);
          if (childCost) {
            entry.shortQty += Number(childCost.shortQty || 0);
            entry.fabricCost += Number(childCost.fabricCost || 0);
            entry.trimCost += Number(childCost.trimCost || 0);
            entry.processCost += Number(childCost.processCost || 0);
            entry.shortPcsCost += Number(childCost.shortPcsCost || 0);
            entry.totalCost += Number(childCost.totalCost || 0);
            entry.formulaCostP += Number(childCost.formulaCostP || 0);
            entry.formulaCostF += Number(childCost.formulaCostF || 0);
            if (!entry.dealerRate) entry.dealerRate += Number(childCost.dealerRate || 0);
            for (const d of childCost.departmentBreakdown || []) {
              const cur = entry.deptAcc.get(d.department) || {
                department: d.department,
                fabricCost: 0,
                trimCost: 0,
                processCost: 0,
                shortQty: 0,
                shortPcsCost: 0,
                totalCost: 0,
                fabricItems: [],
                trimItems: [],
                processItems: [],
                shortageItems: [],
              };
              cur.fabricCost += Number(d.fabricCost || 0);
              cur.trimCost += Number(d.trimCost || 0);
              cur.processCost += Number(d.processCost || 0);
              cur.shortQty += Number(d.shortQty || 0);
              cur.shortPcsCost += Number(d.shortPcsCost || 0);
              cur.totalCost += Number(d.totalCost || 0);
              if (Array.isArray(d.fabricItems)) cur.fabricItems.push(...d.fabricItems);
              if (Array.isArray(d.trimItems)) cur.trimItems.push(...d.trimItems);
              if (Array.isArray(d.processItems)) cur.processItems.push(...d.processItems);
              if (Array.isArray(d.shortageItems)) cur.shortageItems.push(...d.shortageItems);
              entry.deptAcc.set(d.department, cur);
            }
          }
        }
      }
    }

    bySet.set(setSku, entry);
  }

  const items = Array.from(bySet.values()).map((e) => {
    const cutDenom = e.stockInQty > 0 ? e.stockInQty : e.cutQty > 0 ? e.cutQty : Math.max(1, e.targetQty);
    const stockDenom = e.stockInQty > 0 ? e.stockInQty : Math.max(1, e.targetQty);
    const getDept = (name) => Number(e.deptAcc.get(name)?.totalCost || 0);
    const costPerStockInUnit = e.stockInQty > 0 ? round2(e.totalCost / e.stockInQty) : 0;
    const costPerCutUnit = e.cutQty > 0 ? round2(e.totalCost / e.cutQty) : 0;
    const costPerPiece = costPerStockInUnit || costPerCutUnit;
    return {
      key: e.key,
      title: e.title,
      masterSku: e.masterSku,
      subTitle:
        e.lotCount > 0
          ? `${e.lotCount} lot${e.lotCount === 1 ? "" : "s"}`
          : `${e.childrenSet.size} component SKU${e.childrenSet.size === 1 ? "" : "s"}`,
      imageUrl: e.imageUrl,
      worksiteType: e.worksiteType,
      targetQty: round2(e.targetQty),
      cutQty: round2(e.cutQty),
      stockInQty: round2(e.stockInQty),
      completedQty: round2(e.completedQty),
      shortQty: round2(e.shortQty),
      cuttingCost: round2(getDept("Cutting") / cutDenom),
      jobWorkCost: round2(getDept("Job Work") / cutDenom),
      preStitchingCost: round2(getDept("Pre Stitching") / cutDenom),
      stitchingCost: round2(getDept("Stitching") / cutDenom),
      preFinishingCost: round2(getDept("Pre Finishing") / cutDenom),
      finishingCost: round2(getDept("Finishing") / stockDenom),
      repairingCost: round2(getDept("Repairing") / stockDenom),
      otherCost: round2((getDept("Other") + e.shortPcsCost) / stockDenom),
      formulaCostP: round2(e.formulaCostP),
      formulaCostF: round2(e.formulaCostF),
      costPerStockInUnit,
      costPerCutUnit,
      dealerRate: round2(e.dealerRate),
      pnlAmount: e.dealerRate > 0 ? round2(e.dealerRate - costPerPiece) : 0,
      fabricCost: round2(e.fabricCost),
      trimCost: round2(e.trimCost),
      processCost: round2(e.processCost),
      shortPcsCost: round2(e.shortPcsCost),
      totalCost: round2(e.totalCost),
      costPerPiece,
      startDate: e.startDate || "",
      sizeDetails: Array.from(e.sizeAcc.entries()).map(([size, qty]) => ({ size, qty })),
      departmentBreakdown: Array.from(e.deptAcc.values()).map((d) => ({
        ...d,
        fabricCost: round2(d.fabricCost),
        trimCost: round2(d.trimCost),
        processCost: round2(d.processCost),
        shortPcsCost: round2(d.shortPcsCost),
        totalCost: round2(d.totalCost),
      })),
    };
  });

  return { items, summary: buildSummary(items) };
};
