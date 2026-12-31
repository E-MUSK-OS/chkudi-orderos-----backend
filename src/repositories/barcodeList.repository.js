import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureLotBundleBarcodeTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "LotBundleBarcode" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "bundleNo" TEXT NOT NULL,
      "size" TEXT NOT NULL DEFAULT '',
      "bundleQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "bundleBarcode" TEXT NOT NULL,
      "productBarcode" TEXT NOT NULL,
      "printStatus" TEXT NOT NULL DEFAULT 'Printed',
      "scannedBarcodes" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "LotBundleBarcode_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "LotBundleBarcode_user_lot_bundle_uidx"
    ON "LotBundleBarcode" ("userId", "lotNo", "bundleNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "LotBundleBarcode_userId_idx"
    ON "LotBundleBarcode" ("userId")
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

function parseJsonArr(val) {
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

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function formatDdmmyy(date = new Date()) {
  const d = new Date(date);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}${mm}${yy}`;
}

function buildPieceBarcodes(productBarcode, bundleQty) {
  const qty = Math.max(0, Math.round(toNum(bundleQty)));
  if (!qty) return [];
  const base = String(productBarcode || "").trim();
  if (!base) return [];
  const prefix = base.slice(0, -6);
  const tailNum = parseInt(base.slice(-6), 10);
  if (Number.isFinite(tailNum) && base.length >= 6) {
    return Array.from({ length: qty }, (_, idx) => {
      const seq = String(tailNum + idx).padStart(6, "0");
      return `${prefix}${seq}`;
    });
  }
  return Array.from({ length: qty }, (_, idx) =>
    idx === 0 ? base : `${base}-${idx + 1}`
  );
}

async function syncBundlesForUser(userId) {
  await ensureLotBundleBarcodeTable();

  const [crRows, psiRows, siRows, pfiRows, fbiRows, existingRows] =
    await Promise.all([
      safeQuery(
        `SELECT "lotNo", "productSku", "bundles", "createdAt" FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "bundles", "createdAt" FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "bundles", "createdAt" FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "bundles", "createdAt" FROM "PreFinishingIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        [userId]
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "bundles", "createdAt" FROM "FinishingBundleIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        [userId]
      ),
      safeQuery(
        `SELECT "id", "lotNo", "productSku", "bundleNo", "bundleQty", "bundleBarcode", "productBarcode"
         FROM "LotBundleBarcode" WHERE "userId" = $1`,
        [userId]
      ),
    ]);

  const discovered = new Map();
  const ingestRows = (rows) => {
    for (const r of rows) {
      const fallbackLot = String(r.lotNo || "").trim();
      const fallbackSku = String(r.productSku || "").trim();
      for (const b of parseJsonArr(r.bundles)) {
        const lotNo = String(b.lotNo || fallbackLot || "").trim();
        const bundleNo = String(b.bundleNo || b.batchNo || "").trim();
        if (!lotNo || !bundleNo) continue;
        const productSku = String(b.productSku || fallbackSku || "").trim();
        const size = String(b.size || "").trim();
        const qty = toNum(b.qty ?? b.bundleQty ?? b.returnQty ?? b.cutQty ?? 0);
        const key = `${lotNo}::${bundleNo}`;
        const prev = discovered.get(key);
        if (!prev) {
          discovered.set(key, {
            lotNo,
            productSku,
            bundleNo,
            size,
            bundleQty: qty,
            createdAt: r.createdAt || new Date(),
          });
        } else {
          if (productSku && !prev.productSku) prev.productSku = productSku;
          if (size && !prev.size) prev.size = size;
          if (qty > prev.bundleQty) prev.bundleQty = qty;
        }
      }
    }
  };

  ingestRows(crRows);
  ingestRows(psiRows);
  ingestRows(siRows);
  ingestRows(pfiRows);
  ingestRows(fbiRows);

  // Fallback: for lots with CuttingOrder/ProductionTarget cutQty > 0 but no explicit bundles JSONB
  const lotsWithBundles = new Set(Array.from(discovered.values()).map((d) => d.lotNo));
  const [coRows, ptRows] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "cutQty", "createdAt" FROM "CuttingOrder" WHERE "userId" = $1 AND "cutQty" > 0 ORDER BY "createdAt" ASC`,
      [userId]
    ),
    safeQuery(
      `SELECT "lotNo", "productSku", "sizeDetails", "totalQty", "createdAt" FROM "ProductionTarget" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      [userId]
    ),
  ]);
  const ptByLot = new Map();
  for (const pt of ptRows) {
    const ln = String(pt.lotNo || "").trim();
    if (ln && !ptByLot.has(ln)) ptByLot.set(ln, pt);
  }
  for (const co of coRows) {
    const lotNo = String(co.lotNo || "").trim();
    if (!lotNo || lotsWithBundles.has(lotNo)) continue;
    const pt = ptByLot.get(lotNo);
    const productSku = String(co.productSku || pt?.productSku || "").trim();
    const cutQty = toNum(co.cutQty);
    const sizes = parseJsonArr(pt?.sizeDetails).filter((s) => toNum(s?.qty ?? s?.orderQty ?? 0) > 0);
    if (sizes.length > 0) {
      const totalPt = sizes.reduce((acc, s) => acc + toNum(s?.qty ?? s?.orderQty ?? 0), 0);
      let remaining = Math.round(cutQty);
      sizes.forEach((s, idx) => {
        const sizeName = String(s?.size || s?.name || `S${idx + 1}`).trim();
        const rawQty = toNum(s?.qty ?? s?.orderQty ?? 0);
        const qty =
          idx === sizes.length - 1
            ? Math.max(0, remaining)
            : Math.min(remaining, Math.round((rawQty / (totalPt || 1)) * cutQty));
        remaining = Math.max(0, remaining - qty);
        if (qty <= 0) return;
        const bundleNo = `${sizeName}-1`;
        discovered.set(`${lotNo}::${bundleNo}`, {
          lotNo,
          productSku,
          bundleNo,
          size: sizeName,
          bundleQty: qty,
          createdAt: co.createdAt || new Date(),
        });
      });
    } else if (cutQty > 0) {
      const bundleNo = `${lotNo}-B1`;
      discovered.set(`${lotNo}::${bundleNo}`, {
        lotNo,
        productSku,
        bundleNo,
        size: "",
        bundleQty: cutQty,
        createdAt: co.createdAt || new Date(),
      });
    }
    lotsWithBundles.add(lotNo);
  }

  const existingMap = new Map();
  let maxBundleSeq = 3000;
  let maxProductSeq = 2800;

  for (const row of existingRows) {
    const key = `${row.lotNo}::${row.bundleNo}`;
    existingMap.set(key, row);
    const bSeq = parseInt(String(row.bundleBarcode || "").slice(-6), 10);
    if (Number.isFinite(bSeq) && bSeq > maxBundleSeq) maxBundleSeq = bSeq;
    const pSeq = parseInt(String(row.productBarcode || "").slice(-6), 10);
    if (Number.isFinite(pSeq) && pSeq > maxProductSeq) maxProductSeq = pSeq;
  }

  for (const [key, item] of discovered.entries()) {
    const existing = existingMap.get(key);
    if (!existing) {
      maxBundleSeq += 1;
      maxProductSeq += Math.max(1, Math.round(item.bundleQty || 1));
      const ddmmyy = formatDdmmyy(item.createdAt);
      const bundleBarcode = `04${ddmmyy}${String(maxBundleSeq).padStart(6, "0")}`;
      const productBarcode = `01${ddmmyy}${String(maxProductSeq).padStart(6, "0")}`;
      await safeQuery(
        `INSERT INTO "LotBundleBarcode"
           ("id", "userId", "lotNo", "productSku", "bundleNo", "size", "bundleQty", "bundleBarcode", "productBarcode", "printStatus")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Printed')
         ON CONFLICT ("userId", "lotNo", "bundleNo") DO NOTHING`,
        [
          crypto.randomUUID(),
          userId,
          item.lotNo,
          item.productSku,
          item.bundleNo,
          item.size,
          item.bundleQty,
          bundleBarcode,
          productBarcode,
        ]
      );
    } else if (
      (item.bundleQty > 0 && toNum(existing.bundleQty) !== item.bundleQty) ||
      (item.productSku && !existing.productSku)
    ) {
      await safeQuery(
        `UPDATE "LotBundleBarcode"
         SET "bundleQty" = COALESCE(NULLIF($1, 0), "bundleQty"),
             "productSku" = COALESCE(NULLIF($2, ''), "productSku"),
             "updatedAt" = CURRENT_TIMESTAMP
         WHERE "id" = $3`,
        [item.bundleQty, item.productSku, existing.id]
      );
    }
  }
}

async function computeLotStageStatusMap(userId) {
  const [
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
    safeQuery(`SELECT "lotNo" FROM "CuttingReturn" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots", "bundles" FROM "PreStitchingIssue" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots" FROM "PreStitchingReturn" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots", "bundles" FROM "StitchingIssue" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots" FROM "StitchingReturn" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots", "bundles" FROM "PreFinishingIssue" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots" FROM "PreFinishingReturn" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots", "bundles" FROM "FinishingBundleIssue" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots" FROM "FinishingPcsIssue" WHERE "userId" = $1`, [userId]),
    safeQuery(`SELECT "lotNo", "lots" FROM "FinishingReturn" WHERE "userId" = $1`, [userId]),
  ]);

  const stageRank = new Map();
  const markLots = (rows, label, rank) => {
    for (const r of rows) {
      const candidates = new Set();
      if (r.lotNo) {
        String(r.lotNo)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((l) => candidates.add(l));
      }
      for (const l of parseJsonArr(r.lots)) {
        const ln = String(l?.lotNo || "").trim();
        if (ln) candidates.add(ln);
      }
      for (const b of parseJsonArr(r.bundles)) {
        const ln = String(b?.lotNo || "").trim();
        if (ln) candidates.add(ln);
      }
      for (const ln of candidates) {
        const prev = stageRank.get(ln);
        if (!prev || rank > prev.rank) {
          stageRank.set(ln, { label, rank });
        }
      }
    }
  };

  markLots(crRows, "Currently in Cutting", 1);
  markLots(psiRows, "Currently in Pre Stitching", 2);
  markLots(psrRows, "Currently in Pre Stitching", 2);
  markLots(siRows, "Currently in Stitching", 3);
  markLots(srRows, "Currently in Stitching", 3);
  markLots(pfiRows, "Currently in Pre Finishing", 4);
  markLots(pfrRows, "Currently in Pre Finishing", 4);
  markLots(fbiRows, "Currently in Finishing", 5);
  markLots(fpiRows, "Currently in Finishing", 5);
  markLots(frRows, "Currently in Finishing", 6);

  return stageRank;
}

export const getBarcodeListRepo = async (userId, filters = {}) => {
  await syncBundlesForUser(userId);

  const [rows, stageMap] = await Promise.all([
    safeQuery(
      `SELECT "id", "lotNo", "productSku", "bundleNo", "size", "bundleQty",
              "bundleBarcode", "productBarcode", "printStatus", "scannedBarcodes",
              "createdAt", "updatedAt"
       FROM "LotBundleBarcode"
       WHERE "userId" = $1
       ORDER BY "lotNo" ASC, "bundleNo" ASC`,
      [userId]
    ),
    computeLotStageStatusMap(userId),
  ]);

  const lotSet = new Set();
  const skuSet = new Set();
  const lotSkuMap = {};

  for (const r of rows) {
    if (r.lotNo) lotSet.add(r.lotNo);
    if (r.productSku) skuSet.add(r.productSku);
    if (r.lotNo && r.productSku) {
      if (!lotSkuMap[r.lotNo]) lotSkuMap[r.lotNo] = [];
      if (!lotSkuMap[r.lotNo].includes(r.productSku)) {
        lotSkuMap[r.lotNo].push(r.productSku);
      }
    }
  }

  const filterLot = String(filters.lotNo || "").trim();
  const filterSku = String(filters.productSku || "").trim();
  const filterBundleScan = String(filters.bundleBarcode || "").trim().toLowerCase();
  const filterProductScan = String(filters.productBarcode || "").trim().toLowerCase();

  const allMapped = rows.map((r) => {
    const stageInfo = stageMap.get(r.lotNo);
    const pieceBarcodes = buildPieceBarcodes(r.productBarcode, r.bundleQty);
    const scanned = parseJsonArr(r.scannedBarcodes);
    return {
      id: r.id,
      lotNo: r.lotNo,
      productSku: r.productSku,
      bundleNo: r.bundleNo,
      size: r.size || "",
      bundleQty: toNum(r.bundleQty),
      bundleBarcode: r.bundleBarcode,
      productBarcode: r.productBarcode,
      pieceBarcodes,
      scannedBarcodes: scanned,
      printStatus: r.printStatus || "Printed",
      status: stageInfo?.label || "Currently in Cutting",
      createdAt: r.createdAt,
    };
  });

  const filtered = allMapped.filter((item) => {
    if (filterLot && item.lotNo !== filterLot) return false;
    if (filterSku && item.productSku !== filterSku) return false;
    if (filterBundleScan) {
      const matchBundle =
        item.bundleBarcode.toLowerCase().includes(filterBundleScan) ||
        item.bundleNo.toLowerCase().includes(filterBundleScan);
      if (!matchBundle) return false;
    }
    if (filterProductScan) {
      const matchProd =
        item.productBarcode.toLowerCase().includes(filterProductScan) ||
        item.pieceBarcodes.some((pb) =>
          pb.toLowerCase().includes(filterProductScan)
        );
      if (!matchProd) return false;
    }
    return true;
  });

  return {
    items: filtered,
    total: filtered.length,
    filterOptions: {
      lotNumbers: Array.from(lotSet).sort(),
      productSkus: Array.from(skuSet).sort(),
      lotSkuMap,
    },
  };
};

export const scanBundleBarcodeRepo = async (
  userId,
  { lotNo, bundleNo, barcode, action = "scan" }
) => {
  await ensureLotBundleBarcodeTable();
  const cleanLot = String(lotNo || "").trim();
  const cleanBundle = String(bundleNo || "").trim();
  const cleanCode = String(barcode || "").trim();

  if (!cleanLot || !cleanBundle || (!cleanCode && action !== "scan_all" && action !== "remove_all")) {
    const err = new Error("Lot No, Bundle No, and Barcode are required.");
    err.statusCode = 400;
    throw err;
  }

  const rows = await safeQuery(
    `SELECT "id", "bundleQty", "productBarcode", "scannedBarcodes"
     FROM "LotBundleBarcode"
     WHERE "userId" = $1 AND "lotNo" = $2 AND "bundleNo" = $3
     LIMIT 1`,
    [userId, cleanLot, cleanBundle]
  );

  if (!rows.length) {
    const err = new Error("Bundle not found.");
    err.statusCode = 404;
    throw err;
  }

  const row = rows[0];
  const validPieces = buildPieceBarcodes(row.productBarcode, row.bundleQty);
  let updated = [];
  let matchedPiece = cleanCode;

  if (action === "scan_all") {
    updated = [...validPieces];
  } else if (action === "remove_all") {
    updated = [];
  } else {
    matchedPiece = validPieces.find(
      (p) => p.toLowerCase() === cleanCode.toLowerCase()
    );
    if (!matchedPiece) {
      const err = new Error(
        `Barcode "${cleanCode}" does not belong to bundle ${cleanBundle}.`
      );
      err.statusCode = 400;
      throw err;
    }
    const currentScanned = new Set(parseJsonArr(row.scannedBarcodes));
    if (action === "remove") {
      currentScanned.delete(matchedPiece);
    } else {
      currentScanned.add(matchedPiece);
    }
    updated = Array.from(currentScanned);
  }
  await safeQuery(
    `UPDATE "LotBundleBarcode"
     SET "scannedBarcodes" = $1::jsonb,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $2`,
    [JSON.stringify(updated), row.id]
  );

  return {
    lotNo: cleanLot,
    bundleNo: cleanBundle,
    barcode: matchedPiece,
    action,
    scannedBarcodes: updated,
    totalBarcodes: validPieces.length,
    receivedCount: updated.length,
    missingCount: Math.max(0, validPieces.length - updated.length),
  };
};

export const updateBarcodePrintStatusRepo = async (
  userId,
  { id, printStatus = "Printed" }
) => {
  await ensureLotBundleBarcodeTable();
  const status = printStatus === "Not Printed" ? "Not Printed" : "Printed";
  await safeQuery(
    `UPDATE "LotBundleBarcode"
     SET "printStatus" = $1, "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $2 AND "userId" = $3`,
    [status, id, userId]
  );
  return { id, printStatus: status };
};
