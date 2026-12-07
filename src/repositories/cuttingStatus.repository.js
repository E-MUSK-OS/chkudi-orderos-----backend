import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureCuttingLotStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CuttingLotStatus" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT,
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "hasCuttingOrder" BOOLEAN NOT NULL DEFAULT false,
      "hasLayerReturn" BOOLEAN NOT NULL DEFAULT false,
      "hasCuttingReturn" BOOLEAN NOT NULL DEFAULT false,
      "issueDate" TIMESTAMP(3),
      "lastReturnDate" TIMESTAMP(3),
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "readyForStitching" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "issuedInStitching" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "issuedInJobWork" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CuttingLotStatus_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "CuttingLotStatus_userId_lotNo_key"
    ON "CuttingLotStatus" ("userId", "lotNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CuttingLotStatus_userId_idx"
    ON "CuttingLotStatus" ("userId")
  `);
  tableEnsured = true;
}

const ALLOWED_STATUSES = new Set(["Open", "Paused", "Closed", "Completed", "Pending", "Partial"]);

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function splitLots(str) {
  return String(str || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const syncAndGetCuttingStatusRepo = async (userId) => {
  await ensureCuttingLotStatusTable();

  const [targets, orders, layerReturns, returns] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "imageUrl", "totalQty", "partyName", "startDate", "createdAt"
       FROM "ProductionTarget" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "orderNo", "orderDate", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "orderQty", "status", "createdAt"
       FROM "CuttingOrder" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "lotNo", "productSku", "lots", "createdAt"
       FROM "CuttingLayerReturn" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnDate", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "lots", "returnQty", "shortQty", "cuttingOrderStatus", "jobWorkDispatches", "createdAt"
       FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
  ]);

  const targetByLot = new Map();
  for (const t of targets) {
    const ln = String(t.lotNo || "").trim();
    if (!ln || targetByLot.has(ln)) continue;
    targetByLot.set(ln, t);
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
        status: "Open",
        hasCuttingOrder: false,
        hasLayerReturn: false,
        hasCuttingReturn: false,
        issueDate: tgt?.startDate || tgt?.createdAt || null,
        lastReturnDate: null,
        orderQty: 0,
        targetQty: Number(tgt?.totalQty || 0),
        returnedQty: 0,
        shortQty: 0,
        issuedInStitching: 0,
        issuedInJobWork: 0,
        worksiteType: "In House",
        _hasExplicitIssueDate: false,
      });
    }
    return map.get(lotNo);
  };

  for (const o of orders) {
    if (String(o.worksiteType || "In House").trim() === "Out Side") continue;
    const lotNo = String(o.lotNo || "").trim();
    if (!lotNo) continue;
    const entry = ensureLot(lotNo);
    entry.hasCuttingOrder = true;
    if (o.productSku && !entry.productSku) {
      entry.productSku = String(o.productSku).trim();
    }
    if (o.partyId) entry.partyId = o.partyId;
    if (o.partyName) entry.partyName = String(o.partyName).trim();
    if (o.status && ALLOWED_STATUSES.has(String(o.status).trim())) {
      entry.status = String(o.status).trim();
    }
    const oDate = o.orderDate || o.createdAt;
    if (oDate) {
      if (!entry._hasExplicitIssueDate || !entry.issueDate || new Date(oDate) < new Date(entry.issueDate)) {
        entry.issueDate = oDate;
        entry._hasExplicitIssueDate = true;
      }
    }
    entry.orderQty += Number(o.orderQty || 0);
  }

  for (const lr of layerReturns) {
    const lotList = Array.isArray(lr.lots) && lr.lots.length > 0
      ? lr.lots.map((l) => ({ lotNo: String(l.lotNo || "").trim(), productSku: String(l.productSku || "").trim() }))
      : splitLots(lr.lotNo).map((ln, idx) => ({
          lotNo: ln,
          productSku: splitLots(lr.productSku)[idx] || "",
        }));
    for (const l of lotList) {
      if (!l.lotNo) continue;
      const entry = ensureLot(l.lotNo);
      entry.hasLayerReturn = true;
      if (l.productSku && !entry.productSku) entry.productSku = l.productSku;
      const lrDate = lr.entryDate || lr.createdAt;
      if (lrDate && !entry._hasExplicitIssueDate && !entry.issueDate) {
        entry.issueDate = lrDate;
      }
    }
  }

  for (const r of returns) {
    if (String(r.worksiteType || "In House").trim() === "Out Side") continue;
    const lotList = Array.isArray(r.lots) && r.lots.length > 0
      ? r.lots.map((l) => ({ lotNo: String(l.lotNo || "").trim(), productSku: String(l.productSku || "").trim() }))
      : splitLots(r.lotNo).map((ln, idx) => ({
          lotNo: ln,
          productSku: splitLots(r.productSku)[idx] || "",
        }));

    for (const l of lotList) {
      if (!l.lotNo) continue;
      const entry = ensureLot(l.lotNo);
      entry.hasCuttingReturn = true;
      if (l.productSku && !entry.productSku) entry.productSku = l.productSku;
      if (r.partyId && !entry.partyId) entry.partyId = r.partyId;
      if (r.partyName && !entry.partyName) entry.partyName = String(r.partyName).trim();
      if (r.cuttingOrderStatus && ALLOWED_STATUSES.has(String(r.cuttingOrderStatus).trim())) {
        entry.status = String(r.cuttingOrderStatus).trim();
      }
      const rDate = r.returnDate || r.createdAt;
      if (rDate) {
        if (!entry.lastReturnDate || new Date(rDate) > new Date(entry.lastReturnDate)) {
          entry.lastReturnDate = rDate;
        }
      }

      // Split quantities evenly only if multiple lots are on one return, otherwise full qty
      const divisor = lotList.length > 1 ? lotList.length : 1;
      entry.returnedQty += Number(r.returnQty || 0) / divisor;
      entry.shortQty += Number(r.shortQty || 0) / divisor;

      if (Array.isArray(r.jobWorkDispatches)) {
        for (const d of r.jobWorkDispatches) {
          const dQty = Number(d?.qty || 0) / divisor;
          const proc = String(d?.processName || "").trim().toLowerCase();
          if (proc === "stitching") {
            entry.issuedInStitching += dQty;
          } else if (dQty > 0) {
            entry.issuedInJobWork += dQty;
          }
        }
      }
    }
  }

  const activeLots = Array.from(map.values());
  const activeLotNos = activeLots.map((e) => e.lotNo);

  if (activeLotNos.length === 0) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "CuttingLotStatus" WHERE "userId" = $1`,
      userId
    );
  } else {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "CuttingLotStatus" WHERE "userId" = $1 AND NOT ("lotNo" = ANY($2::text[]))`,
      userId,
      activeLotNos
    );
  }

  for (const e of activeLots) {
    const orderQty = e.orderQty > 0 ? e.orderQty : e.targetQty;
    const returnedQty = Number(e.returnedQty.toFixed(2));
    const shortQty = Number(e.shortQty.toFixed(2));
    const pendingQty = Math.max(0, Number((orderQty - returnedQty - shortQty).toFixed(2)));
    const issuedInStitching = Number(e.issuedInStitching.toFixed(2));
    const issuedInJobWork = Number(e.issuedInJobWork.toFixed(2));
    const readyForStitching = Math.max(
      0,
      Number((returnedQty - issuedInStitching - issuedInJobWork).toFixed(2))
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO "CuttingLotStatus" (
        "id", "userId", "lotNo", "productSku", "imageUrl",
        "partyId", "partyName", "status",
        "hasCuttingOrder", "hasLayerReturn", "hasCuttingReturn",
        "issueDate", "lastReturnDate",
        "orderQty", "returnedQty", "shortQty", "pendingQty",
        "readyForStitching", "issuedInStitching", "issuedInJobWork",
        "worksiteType", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8,
        $9, $10, $11,
        $12, $13,
        $14, $15, $16, $17,
        $18, $19, $20,
        $21, NOW(), NOW()
      )
      ON CONFLICT ("userId", "lotNo") DO UPDATE SET
        "productSku" = EXCLUDED."productSku",
        "imageUrl" = EXCLUDED."imageUrl",
        "partyId" = EXCLUDED."partyId",
        "partyName" = EXCLUDED."partyName",
        "status" = EXCLUDED."status",
        "hasCuttingOrder" = EXCLUDED."hasCuttingOrder",
        "hasLayerReturn" = EXCLUDED."hasLayerReturn",
        "hasCuttingReturn" = EXCLUDED."hasCuttingReturn",
        "issueDate" = EXCLUDED."issueDate",
        "lastReturnDate" = EXCLUDED."lastReturnDate",
        "orderQty" = EXCLUDED."orderQty",
        "returnedQty" = EXCLUDED."returnedQty",
        "shortQty" = EXCLUDED."shortQty",
        "pendingQty" = EXCLUDED."pendingQty",
        "readyForStitching" = EXCLUDED."readyForStitching",
        "issuedInStitching" = EXCLUDED."issuedInStitching",
        "issuedInJobWork" = EXCLUDED."issuedInJobWork",
        "worksiteType" = EXCLUDED."worksiteType",
        "updatedAt" = NOW()`,
      crypto.randomUUID(),
      userId,
      e.lotNo,
      e.productSku,
      e.imageUrl,
      e.partyId,
      e.partyName,
      e.status,
      e.hasCuttingOrder,
      e.hasLayerReturn,
      e.hasCuttingReturn,
      e.issueDate ? new Date(e.issueDate) : null,
      e.lastReturnDate ? new Date(e.lastReturnDate) : null,
      orderQty,
      returnedQty,
      shortQty,
      pendingQty,
      readyForStitching,
      issuedInStitching,
      issuedInJobWork,
      e.worksiteType
    );
  }

  const records = await prisma.$queryRawUnsafe(
    `SELECT
       "id", "userId", "lotNo", "productSku", "imageUrl",
       "partyId", "partyName", "status",
       "hasCuttingOrder", "hasLayerReturn", "hasCuttingReturn",
       "issueDate", "lastReturnDate",
       "orderQty", "returnedQty", "shortQty", "pendingQty",
       "readyForStitching", "issuedInStitching", "issuedInJobWork",
       "worksiteType", "createdAt", "updatedAt"
     FROM "CuttingLotStatus"
     WHERE "userId" = $1
     ORDER BY "issueDate" DESC NULLS LAST, "updatedAt" DESC`,
    userId
  );

  return { records: Array.isArray(records) ? records : [] };
};

export const updateCuttingLotStatusValueRepo = async (userId, lotNo, status) => {
  await ensureCuttingLotStatusTable();
  const nextStatus = ALLOWED_STATUSES.has(String(status || "").trim())
    ? String(status).trim()
    : "Open";

  await prisma.$executeRawUnsafe(
    `UPDATE "CuttingLotStatus" SET "status" = $1, "updatedAt" = NOW() WHERE "userId" = $2 AND "lotNo" = $3`,
    nextStatus,
    userId,
    lotNo
  );

  try {
    await prisma.$executeRawUnsafe(
      `UPDATE "CuttingOrder" SET "status" = $1, "updatedAt" = NOW() WHERE "userId" = $2 AND "lotNo" = $3`,
      nextStatus,
      userId,
      lotNo
    );
  } catch {
    // ignore if table/row missing
  }

  try {
    await prisma.$executeRawUnsafe(
      `UPDATE "CuttingReturn" SET "cuttingOrderStatus" = $1, "updatedAt" = NOW() WHERE "userId" = $2 AND "lotNo" = $3`,
      nextStatus,
      userId,
      lotNo
    );
  } catch {
    // ignore if table/row missing
  }

  return { lotNo, status: nextStatus };
};
