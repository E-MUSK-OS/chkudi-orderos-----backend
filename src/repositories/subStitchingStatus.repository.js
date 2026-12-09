import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureSubStitchingStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SubStitchingStatus" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT,
      "masterId" TEXT,
      "masterName" TEXT NOT NULL DEFAULT '',
      "workerId" TEXT,
      "workerName" TEXT NOT NULL DEFAULT '',
      "processName" TEXT NOT NULL DEFAULT '',
      "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'Open',
      "lastEntryDate" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SubStitchingStatus_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "SubStitchingStatus_userId_rowKey_key"
    ON "SubStitchingStatus"("userId", "rowKey")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "SubStitchingStatus_userId_idx"
    ON "SubStitchingStatus"("userId")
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

export async function syncAndGetSubStitchingStatusRepo(userId) {
  await ensureSubStitchingStatusTable();

  const [targets, issueReturnRows, readyReturnRows] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "imageUrl", "partyName", "category", "createdAt"
       FROM "ProductionTarget" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "recordType", "processName", "lotNo", "productSku",
              "masterId", "masterName", "workerId", "workerName", "lots", "bundles",
              "issueQty", "receivedQty", "shortQty", "createdAt"
       FROM "SubStitchingIssueReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "recordType", "processName", "lotNo", "productSku",
              "masterId", "masterName", "workerId", "workerName", "lots", "bundles",
              "issueQty", "receivedQty", "shortQty", "createdAt"
       FROM "SubStitchingReadyToReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" ASC`,
      userId
    ),
  ]);

  const targetByLot = new Map();
  for (const t of targets) {
    const ln = String(t.lotNo || "").trim();
    if (ln && !targetByLot.has(ln)) {
      targetByLot.set(ln, t);
    }
  }

  const aggMap = new Map();

  const addEntry = ({
    lotNo,
    productSku,
    masterId,
    masterName,
    workerId,
    workerName,
    processName,
    issueQty,
    receivedQty,
    shortQty,
    entryDate,
  }) => {
    const cleanLot = String(lotNo || "").trim();
    if (!cleanLot) return;

    const cleanMaster = String(masterName || "").trim();
    const cleanWorker = String(workerName || "").trim();
    const cleanProcess = String(processName || "Sub Stitching").trim() || "Sub Stitching";
    const rowKey = `${cleanLot}::${cleanMaster.toLowerCase()}::${cleanWorker.toLowerCase()}::${cleanProcess.toLowerCase()}`;

    const tgt = targetByLot.get(cleanLot);
    const existing = aggMap.get(rowKey) || {
      rowKey,
      lotNo: cleanLot,
      productSku: String(productSku || tgt?.productSku || "").trim(),
      imageUrl: tgt?.imageUrl || null,
      masterId: masterId ? String(masterId) : null,
      masterName: cleanMaster,
      workerId: workerId ? String(workerId) : null,
      workerName: cleanWorker,
      processName: cleanProcess,
      issueQty: 0,
      receivedQty: 0,
      shortQty: 0,
      lastEntryDate: null,
    };

    if (!existing.productSku && (productSku || tgt?.productSku)) {
      existing.productSku = String(productSku || tgt?.productSku || "").trim();
    }
    if (!existing.masterId && masterId) existing.masterId = String(masterId);
    if (!existing.workerId && workerId) existing.workerId = String(workerId);

    existing.issueQty += Number(issueQty || 0);
    existing.receivedQty += Number(receivedQty || 0);
    existing.shortQty += Number(shortQty || 0);

    if (entryDate) {
      const dt = new Date(entryDate);
      if (!Number.isNaN(dt.getTime())) {
        if (!existing.lastEntryDate || dt > existing.lastEntryDate) {
          existing.lastEntryDate = dt;
        }
      }
    }

    aggMap.set(rowKey, existing);
  };

  const processRecord = (rec, isReadyReturn = false) => {
    const bundles = Array.isArray(rec.bundles) ? rec.bundles : [];
    const lots = Array.isArray(rec.lots) ? rec.lots : [];
    const rType = String(rec.recordType || (isReadyReturn ? "Return" : "Issue")).toLowerCase();

    if (bundles.length > 0) {
      const perLot = new Map();
      for (const b of bundles) {
        if (b?.selected === false) continue;
        const bLot = String(b?.lotNo || rec.lotNo || lots[0]?.lotNo || "").trim();
        if (!bLot) continue;
        const cur = perLot.get(bLot) || {
          lotNo: bLot,
          productSku: String(b?.productSku || rec.productSku || ""),
          issueQty: 0,
          receivedQty: 0,
          shortQty: 0,
        };
        if (!isReadyReturn && (rType === "issue" || rType === "return & issue")) {
          cur.issueQty += Number(b?.issueQty ?? b?.bundleQty ?? 0);
        }
        if (isReadyReturn || rType === "return" || rType === "return & issue") {
          cur.receivedQty += Number(b?.receivedQty ?? 0);
          cur.shortQty += Number(b?.shortQty ?? 0);
        }
        perLot.set(bLot, cur);
      }
      if (perLot.size > 0) {
        for (const item of perLot.values()) {
          addEntry({
            lotNo: item.lotNo,
            productSku: item.productSku,
            masterId: rec.masterId,
            masterName: rec.masterName,
            workerId: rec.workerId,
            workerName: rec.workerName,
            processName: rec.processName,
            issueQty: item.issueQty,
            receivedQty: item.receivedQty,
            shortQty: item.shortQty,
            entryDate: rec.entryDate || rec.createdAt,
          });
        }
        return;
      }
    }

    const lotNos =
      lots.length > 0
        ? lots.map((l) => String(l?.lotNo || "").trim()).filter(Boolean)
        : splitCsv(rec.lotNo);

    if (lotNos.length === 0) return;

    const divisor = lotNos.length;
    const iss = !isReadyReturn && (rType === "issue" || rType === "return & issue")
      ? Number(rec.issueQty || 0) / divisor
      : 0;
    const rcv = isReadyReturn || rType === "return" || rType === "return & issue"
      ? Number(rec.receivedQty || 0) / divisor
      : 0;
    const sht = isReadyReturn || rType === "return" || rType === "return & issue"
      ? Number(rec.shortQty || 0) / divisor
      : 0;

    lotNos.forEach((ln, idx) => {
      const lotObj = lots[idx];
      addEntry({
        lotNo: ln,
        productSku: lotObj?.productSku || rec.productSku || "",
        masterId: rec.masterId,
        masterName: rec.masterName,
        workerId: rec.workerId,
        workerName: rec.workerName,
        processName: rec.processName,
        issueQty: iss,
        receivedQty: rcv,
        shortQty: sht,
        entryDate: rec.entryDate || rec.createdAt,
      });
    });
  };

  for (const r of issueReturnRows) processRecord(r, false);
  for (const r of readyReturnRows) processRecord(r, true);

  const activeKeys = [];
  for (const item of aggMap.values()) {
    const pendingQty = Math.max(0, item.issueQty - item.receivedQty - item.shortQty);
    let status = "Open";
    if (item.issueQty > 0 && pendingQty === 0) {
      status = "Completed";
    } else if (item.receivedQty > 0 || item.shortQty > 0) {
      status = "Partially Completed";
    }

    activeKeys.push(item.rowKey);

    await prisma.$executeRawUnsafe(
      `INSERT INTO "SubStitchingStatus" (
         "id", "userId", "rowKey", "lotNo", "productSku", "imageUrl",
         "masterId", "masterName", "workerId", "workerName", "processName",
         "issueQty", "receivedQty", "shortQty", "pendingQty", "status",
         "lastEntryDate", "updatedAt"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, CURRENT_TIMESTAMP)
       ON CONFLICT ("userId", "rowKey")
       DO UPDATE SET
         "lotNo" = EXCLUDED."lotNo",
         "productSku" = EXCLUDED."productSku",
         "imageUrl" = EXCLUDED."imageUrl",
         "masterId" = EXCLUDED."masterId",
         "masterName" = EXCLUDED."masterName",
         "workerId" = EXCLUDED."workerId",
         "workerName" = EXCLUDED."workerName",
         "processName" = EXCLUDED."processName",
         "issueQty" = EXCLUDED."issueQty",
         "receivedQty" = EXCLUDED."receivedQty",
         "shortQty" = EXCLUDED."shortQty",
         "pendingQty" = EXCLUDED."pendingQty",
         "status" = EXCLUDED."status",
         "lastEntryDate" = EXCLUDED."lastEntryDate",
         "updatedAt" = CURRENT_TIMESTAMP`,
      crypto.randomUUID(),
      userId,
      item.rowKey,
      item.lotNo,
      item.productSku,
      item.imageUrl,
      item.masterId,
      item.masterName,
      item.workerId,
      item.workerName,
      item.processName,
      item.issueQty,
      item.receivedQty,
      item.shortQty,
      pendingQty,
      status,
      item.lastEntryDate
    );
  }

  if (activeKeys.length === 0) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "SubStitchingStatus" WHERE "userId" = $1`,
      userId
    );
  } else {
    const placeholders = activeKeys.map((_, idx) => `$${idx + 2}`).join(", ");
    await prisma.$executeRawUnsafe(
      `DELETE FROM "SubStitchingStatus" WHERE "userId" = $1 AND "rowKey" NOT IN (${placeholders})`,
      userId,
      ...activeKeys
    );
  }

  const rows = await prisma.$queryRawUnsafe(
    `SELECT "id", "userId", "rowKey", "lotNo", "productSku", "imageUrl",
            "masterId", "masterName", "workerId", "workerName", "processName",
            "issueQty", "receivedQty", "shortQty", "pendingQty", "status",
            "lastEntryDate", "createdAt", "updatedAt"
     FROM "SubStitchingStatus"
     WHERE "userId" = $1
     ORDER BY "lastEntryDate" DESC NULLS LAST, "lotNo" ASC`,
    userId
  );

  const records = (Array.isArray(rows) ? rows : []).map((r) => ({
    ...r,
    issueQty: Number(r.issueQty || 0),
    receivedQty: Number(r.receivedQty || 0),
    shortQty: Number(r.shortQty || 0),
    pendingQty: Number(r.pendingQty || 0),
  }));

  const summary = records.reduce(
    (acc, r) => {
      acc.totalIssueQty += r.issueQty;
      acc.totalReceivedQty += r.receivedQty;
      acc.totalShortQty += r.shortQty;
      acc.totalPendingQty += r.pendingQty;
      return acc;
    },
    {
      totalRows: records.length,
      totalIssueQty: 0,
      totalReceivedQty: 0,
      totalShortQty: 0,
      totalPendingQty: 0,
    }
  );

  return { records, summary };
}
