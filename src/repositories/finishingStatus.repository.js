import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureFinishingLotStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "FinishingLotStatus" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT,
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "processName" TEXT NOT NULL DEFAULT 'Finishing',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "hasIssue" BOOLEAN NOT NULL DEFAULT false,
      "hasReturn" BOOLEAN NOT NULL DEFAULT false,
      "issueDate" TIMESTAMP(3),
      "lastReturnDate" TIMESTAMP(3),
      "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "readyForFinishing" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "issuedInFinishing" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FinishingLotStatus_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "FinishingLotStatus_userId_lotNo_key"
    ON "FinishingLotStatus"("userId", "lotNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "FinishingLotStatus_userId_idx"
    ON "FinishingLotStatus"("userId")
  `);
  tableEnsured = true;
}

const safeQuery = async (sql, ...params) => {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
};

const splitCsv = (val) =>
  String(val || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export async function syncAndGetFinishingStatusRepo(userId) {
  await ensureFinishingLotStatusTable();

  const [targets, pcsIssues, bundleIssues, returns, deskReturns, products] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "imageUrl", "partyName", "startDate", "createdAt"
       FROM "ProductionTarget" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "qty", "status", "createdAt"
       FROM "FinishingPcsIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "lots", "bundles", "qty", "status", "createdAt"
       FROM "FinishingBundleIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "returnQty", "shortQty", "stockInQty", "status", "createdAt"
       FROM "FinishingReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "lotNo", "productSku", "partyId", "partyName",
              "items", "receivedQty", "shortQty", "createdAt"
       FROM "FinishingReturnDesk" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    prisma.product
      .findMany({
        where: { userId },
        select: {
          masterSku: true,
          sku: true,
          myntraSku: true,
          imageUrl: true,
          imgfileurl: true,
          variants: {
            select: {
              variantSku: true,
              myntraSku: true,
              imageUrl: true,
              imgfileurl: true,
              attributes: {
                select: {
                  attributeValue: true,
                  productAttribute: { select: { attributeName: true } },
                },
              },
            },
          },
        },
      })
      .catch(() => []),
  ]);

  const imageBySku = new Map();
  const setSkuImg = (key, url) => {
    const k = String(key || "").trim().toLowerCase();
    const u = String(url || "").trim();
    if (k && u && !imageBySku.has(k)) imageBySku.set(k, u);
  };
  for (const p of Array.isArray(products) ? products : []) {
    const pImg = p.imageUrl || p.imgfileurl || null;
    const masterSku = String(p.masterSku || p.sku || "").trim();
    if (pImg) {
      setSkuImg(masterSku, pImg);
      setSkuImg(p.sku, pImg);
      setSkuImg(p.myntraSku, pImg);
    }
    for (const v of Array.isArray(p.variants) ? p.variants : []) {
      const vImg = v.imageUrl || v.imgfileurl || pImg;
      if (!vImg) continue;
      setSkuImg(v.variantSku, vImg);
      setSkuImg(v.myntraSku, vImg);
      let color = "";
      for (const a of Array.isArray(v.attributes) ? v.attributes : []) {
        const attrName = String(a.productAttribute?.attributeName || "").trim().toLowerCase();
        if (attrName === "colour" || attrName === "color") {
          color = String(a.attributeValue || "").trim();
          break;
        }
      }
      if (masterSku && color) {
        setSkuImg(`${masterSku}-${color}`, vImg);
      }
    }
  }

  const resolveSkuImage = (sku) => {
    const raw = String(sku || "").trim().toLowerCase();
    if (!raw) return null;
    if (imageBySku.has(raw)) return imageBySku.get(raw);
    const parts = raw.split("-");
    while (parts.length > 1) {
      parts.pop();
      const candidate = parts.join("-");
      if (imageBySku.has(candidate)) return imageBySku.get(candidate);
    }
    return null;
  };

  const targetByLot = new Map();
  for (const t of targets) {
    const ln = String(t.lotNo || "").trim();
    if (ln && !targetByLot.has(ln)) targetByLot.set(ln, t);
  }

  const map = new Map();
  const ensureLot = (lotNo) => {
    if (!map.has(lotNo)) {
      const tgt = targetByLot.get(lotNo);
      map.set(lotNo, {
        lotNo,
        productSku: String(tgt?.productSku || "").trim(),
        imageUrl: tgt?.imageUrl || null,
        partyId: null,
        partyName: String(tgt?.partyName || "").trim(),
        worksiteType: "In House",
        processName: "Finishing",
        hasIssue: false,
        hasReturn: false,
        issueDate: null,
        lastReturnDate: null,
        issueQty: 0,
        returnedQty: 0,
        shortQty: 0,
        stockInQty: 0,
      });
    }
    return map.get(lotNo);
  };

  // PCS Issues
  for (const iss of pcsIssues) {
    const lotNos = splitCsv(iss.lotNo);
    const q = Number(iss.qty || 0) / Math.max(1, lotNos.length);
    for (const ln of lotNos) {
      const entry = ensureLot(ln);
      entry.hasIssue = true;
      entry.issueQty += q;
      if (!entry.productSku && iss.productSku) entry.productSku = String(iss.productSku);
      if (iss.partyId) entry.partyId = String(iss.partyId);
      if (iss.partyName) entry.partyName = String(iss.partyName);
      if (iss.worksiteType) entry.worksiteType = String(iss.worksiteType);
      if (iss.processName) entry.processName = String(iss.processName);
      const dt = iss.issueDate ? new Date(iss.issueDate) : new Date(iss.createdAt);
      if (!Number.isNaN(dt.getTime()) && (!entry.issueDate || dt < entry.issueDate)) {
        entry.issueDate = dt;
      }
    }
  }

  // Bundle Issues
  for (const iss of bundleIssues) {
    const bundles = Array.isArray(iss.bundles) ? iss.bundles : [];
    const lots = Array.isArray(iss.lots) ? iss.lots : [];
    const perLot = new Map();
    if (bundles.length > 0) {
      for (const b of bundles) {
        const bLot = String(b?.lotNo || iss.lotNo || lots[0]?.lotNo || "").trim();
        if (!bLot) continue;
        perLot.set(bLot, (perLot.get(bLot) || 0) + Number(b?.qty ?? b?.bundleQty ?? 0));
      }
    } else if (lots.length > 0) {
      for (const l of lots) {
        const bLot = String(l?.lotNo || "").trim();
        if (!bLot) continue;
        perLot.set(bLot, (perLot.get(bLot) || 0) + Number(l?.qty || 0));
      }
    } else {
      const lotNos = splitCsv(iss.lotNo);
      const q = Number(iss.qty || 0) / Math.max(1, lotNos.length);
      for (const ln of lotNos) perLot.set(ln, (perLot.get(ln) || 0) + q);
    }
    for (const [ln, qty] of perLot.entries()) {
      const entry = ensureLot(ln);
      entry.hasIssue = true;
      entry.issueQty += qty;
      if (!entry.productSku && iss.productSku) entry.productSku = String(iss.productSku);
      if (iss.partyId) entry.partyId = String(iss.partyId);
      if (iss.partyName) entry.partyName = String(iss.partyName);
      if (iss.worksiteType) entry.worksiteType = String(iss.worksiteType);
      const dt = iss.issueDate ? new Date(iss.issueDate) : new Date(iss.createdAt);
      if (!Number.isNaN(dt.getTime()) && (!entry.issueDate || dt < entry.issueDate)) {
        entry.issueDate = dt;
      }
    }
  }

  // Finishing Returns
  for (const r of returns) {
    const lotNos = splitCsv(r.lotNo);
    const rQty = Number(r.returnQty || 0) / Math.max(1, lotNos.length);
    const sQty = Number(r.shortQty || 0) / Math.max(1, lotNos.length);
    const stQty = Number(r.stockInQty || 0) / Math.max(1, lotNos.length);
    for (const ln of lotNos) {
      const entry = ensureLot(ln);
      entry.hasReturn = true;
      entry.returnedQty += rQty;
      entry.shortQty += sQty;
      entry.stockInQty += stQty;
      if (!entry.productSku && r.productSku) entry.productSku = String(r.productSku);
      if (r.partyId) entry.partyId = String(r.partyId);
      if (r.partyName) entry.partyName = String(r.partyName);
      const dt = r.returnDate ? new Date(r.returnDate) : new Date(r.createdAt);
      if (!Number.isNaN(dt.getTime()) && (!entry.lastReturnDate || dt > entry.lastReturnDate)) {
        entry.lastReturnDate = dt;
      }
    }
  }

  // Finishing Return Desk entries
  for (const d of deskReturns) {
    const items = Array.isArray(d.items) ? d.items : [];
    const perLot = new Map();
    if (items.length > 0) {
      for (const it of items) {
        const bLot = String(it?.lotNo || d.lotNo || "").trim();
        if (!bLot) continue;
        const cur = perLot.get(bLot) || { ret: 0, sht: 0 };
        cur.ret += Number(it?.receivedQty || 0);
        cur.sht += Number(it?.shortQty || 0);
        perLot.set(bLot, cur);
      }
    } else {
      const lotNos = splitCsv(d.lotNo);
      const rQty = Number(d.receivedQty || 0) / Math.max(1, lotNos.length);
      const sQty = Number(d.shortQty || 0) / Math.max(1, lotNos.length);
      for (const ln of lotNos) perLot.set(ln, { ret: rQty, sht: sQty });
    }
    for (const [ln, vals] of perLot.entries()) {
      const entry = ensureLot(ln);
      entry.hasReturn = true;
      entry.returnedQty += vals.ret;
      entry.shortQty += vals.sht;
      const dt = d.entryDate ? new Date(d.entryDate) : new Date(d.createdAt);
      if (!Number.isNaN(dt.getTime()) && (!entry.lastReturnDate || dt > entry.lastReturnDate)) {
        entry.lastReturnDate = dt;
      }
    }
  }

  const activeLots = [];
  for (const item of map.values()) {
    if (!item.imageUrl && item.productSku) {
      item.imageUrl = resolveSkuImage(item.productSku);
    }
    const pendingQty = Math.max(0, item.issueQty - item.returnedQty - item.shortQty);
    const readyForStockIn = Math.max(0, item.returnedQty - item.stockInQty);
    const issuedInStockIn = item.stockInQty;
    let status = "Open";
    if (item.issueQty > 0 && pendingQty === 0) status = "Completed";
    else if (item.returnedQty > 0 || item.shortQty > 0) status = "Partially Completed";

    activeLots.push(item.lotNo);

    await prisma.$executeRawUnsafe(
      `INSERT INTO "FinishingLotStatus" (
         "id", "userId", "lotNo", "productSku", "imageUrl",
         "partyId", "partyName", "worksiteType", "processName", "status",
         "hasIssue", "hasReturn", "issueDate", "lastReturnDate",
         "issueQty", "returnedQty", "shortQty", "pendingQty",
         "readyForFinishing", "issuedInFinishing", "updatedAt"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, CURRENT_TIMESTAMP)
       ON CONFLICT ("userId", "lotNo")
       DO UPDATE SET
         "productSku" = EXCLUDED."productSku",
         "imageUrl" = EXCLUDED."imageUrl",
         "partyId" = EXCLUDED."partyId",
         "partyName" = EXCLUDED."partyName",
         "worksiteType" = EXCLUDED."worksiteType",
         "processName" = EXCLUDED."processName",
         "status" = EXCLUDED."status",
         "hasIssue" = EXCLUDED."hasIssue",
         "hasReturn" = EXCLUDED."hasReturn",
         "issueDate" = EXCLUDED."issueDate",
         "lastReturnDate" = EXCLUDED."lastReturnDate",
         "issueQty" = EXCLUDED."issueQty",
         "returnedQty" = EXCLUDED."returnedQty",
         "shortQty" = EXCLUDED."shortQty",
         "pendingQty" = EXCLUDED."pendingQty",
         "readyForFinishing" = EXCLUDED."readyForFinishing",
         "issuedInFinishing" = EXCLUDED."issuedInFinishing",
         "updatedAt" = CURRENT_TIMESTAMP`,
      crypto.randomUUID(),
      userId,
      item.lotNo,
      item.productSku,
      item.imageUrl,
      item.partyId,
      item.partyName,
      item.worksiteType,
      item.processName,
      status,
      item.hasIssue,
      item.hasReturn,
      item.issueDate,
      item.lastReturnDate,
      item.issueQty,
      item.returnedQty,
      item.shortQty,
      pendingQty,
      readyForStockIn,
      issuedInStockIn
    );
  }

  if (activeLots.length === 0) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "FinishingLotStatus" WHERE "userId" = $1`,
      userId
    );
  } else {
    const placeholders = activeLots.map((_, idx) => `$${idx + 2}`).join(", ");
    await prisma.$executeRawUnsafe(
      `DELETE FROM "FinishingLotStatus" WHERE "userId" = $1 AND "lotNo" NOT IN (${placeholders})`,
      userId,
      ...activeLots
    );
  }

  const rows = await prisma.$queryRawUnsafe(
    `SELECT "id", "userId", "lotNo", "productSku", "imageUrl",
            "partyId", "partyName", "worksiteType", "processName", "status",
            "hasIssue", "hasReturn", "issueDate", "lastReturnDate",
            "issueQty", "returnedQty", "shortQty", "pendingQty",
            "readyForFinishing", "issuedInFinishing", "createdAt", "updatedAt"
     FROM "FinishingLotStatus"
     WHERE "userId" = $1
     ORDER BY "issueDate" DESC NULLS LAST, "lotNo" ASC`,
    userId
  );

  const records = (Array.isArray(rows) ? rows : []).map((r) => ({
    ...r,
    issueQty: Number(r.issueQty || 0),
    returnedQty: Number(r.returnedQty || 0),
    shortQty: Number(r.shortQty || 0),
    pendingQty: Number(r.pendingQty || 0),
    readyForFinishing: Number(r.readyForFinishing || 0),
    issuedInFinishing: Number(r.issuedInFinishing || 0),
  }));

  const summary = records.reduce(
    (acc, r) => {
      acc.totalIssueQty += r.issueQty;
      acc.totalReturnedQty += r.returnedQty;
      acc.totalShortQty += r.shortQty;
      acc.totalPendingQty += r.pendingQty;
      acc.totalReadyForFinishing += r.readyForFinishing;
      acc.totalIssuedInFinishing += r.issuedInFinishing;
      return acc;
    },
    {
      totalLots: records.length,
      totalIssueQty: 0,
      totalReturnedQty: 0,
      totalShortQty: 0,
      totalPendingQty: 0,
      totalReadyForFinishing: 0,
      totalIssuedInFinishing: 0,
    }
  );

  return { records, summary };
}
