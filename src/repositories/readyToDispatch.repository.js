import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureReadyToDispatchTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ReadyToDispatch" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "sourceKey" TEXT NOT NULL,
      "sourceType" TEXT NOT NULL DEFAULT 'FinishingReturn',
      "sourceId" TEXT NOT NULL,
      "srNo" TEXT NOT NULL DEFAULT '',
      "refDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "productSku" TEXT NOT NULL DEFAULT '',
      "refParty" TEXT NOT NULL DEFAULT '',
      "stockQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "partyName" TEXT NOT NULL DEFAULT '',
      "refSource" TEXT NOT NULL DEFAULT 'Sales',
      "status" TEXT NOT NULL DEFAULT 'Ready',
      "dispatchedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ReadyToDispatch_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ReadyToDispatch_userId_sourceKey_key"
    ON "ReadyToDispatch"("userId", "sourceKey")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ReadyToDispatch_userId_idx"
    ON "ReadyToDispatch"("userId")
  `);
  tableEnsured = true;
}

const RTD_COLS = `
  "id", "userId", "sourceKey", "sourceType", "sourceId",
  "srNo", "refDate", "productSku", "refParty", "stockQty",
  "partyName", "refSource", "status", "dispatchedAt",
  "createdAt", "updatedAt"
`;

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function syncAndGetReadyToDispatchRepo(userId) {
  await ensureReadyToDispatchTable();

  const [finishingReturns, setMakings] = await Promise.all([
    safeQuery(
      `SELECT "id", "fprNo", "returnDate", "productSku", "partyName", "stockInQty", "returnQty", "createdAt"
       FROM "FinishingReturn"
       WHERE "userId" = $1 AND ("stockInQty" > 0 OR "returnQty" > 0)
       ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "batchId", "setDate", "productSku", "companyName", "brand", "stockInQty", "status", "createdAt"
       FROM "SetMaking"
       WHERE "userId" = $1 AND "stockInQty" > 0
       ORDER BY "setDate" DESC, "createdAt" DESC`,
      userId
    ),
  ]);

  const activeKeys = [];

  // Sync Finishing Returns -> ReadyToDispatch (Sales)
  for (const r of finishingReturns) {
    const sourceKey = `FPR:${r.id}`;
    activeKeys.push(sourceKey);
    const qty = Number(r.stockInQty || r.returnQty || 0);
    const refDate = r.returnDate ? new Date(r.returnDate) : new Date(r.createdAt);
    await prisma.$executeRawUnsafe(
      `INSERT INTO "ReadyToDispatch" (
         "id", "userId", "sourceKey", "sourceType", "sourceId",
         "srNo", "refDate", "productSku", "refParty", "stockQty",
         "partyName", "refSource", "status", "updatedAt"
       )
       VALUES ($1,$2,$3,'FinishingReturn',$4,$5,$6,$7,$8,$9,$10,'Sales','Ready',CURRENT_TIMESTAMP)
       ON CONFLICT ("userId", "sourceKey")
       DO UPDATE SET
         "srNo" = EXCLUDED."srNo",
         "refDate" = EXCLUDED."refDate",
         "productSku" = EXCLUDED."productSku",
         "refParty" = EXCLUDED."refParty",
         "stockQty" = EXCLUDED."stockQty",
         "partyName" = EXCLUDED."partyName",
         "refSource" = EXCLUDED."refSource",
         "updatedAt" = CURRENT_TIMESTAMP`,
      crypto.randomUUID(),
      userId,
      sourceKey,
      String(r.id),
      String(r.fprNo || "-"),
      Number.isNaN(refDate.getTime()) ? new Date() : refDate,
      String(r.productSku || "-"),
      String(r.partyName || ""),
      qty,
      String(r.partyName || "-")
    );
  }

  // Sync Set Making batches -> ReadyToDispatch (Set Making)
  for (const sm of setMakings) {
    const sourceKey = `SM:${sm.id}`;
    activeKeys.push(sourceKey);
    const qty = Number(sm.stockInQty || 0);
    const refDate = sm.setDate ? new Date(sm.setDate) : new Date(sm.createdAt);
    const preStatus = sm.status === "Dispatched" ? "Dispatched" : "Ready";
    await prisma.$executeRawUnsafe(
      `INSERT INTO "ReadyToDispatch" (
         "id", "userId", "sourceKey", "sourceType", "sourceId",
         "srNo", "refDate", "productSku", "refParty", "stockQty",
         "partyName", "refSource", "status", "dispatchedAt", "updatedAt"
       )
       VALUES ($1,$2,$3,'SetMaking',$4,$5,$6,$7,$8,$9,$10,'Set Making',$11,$12,CURRENT_TIMESTAMP)
       ON CONFLICT ("userId", "sourceKey")
       DO UPDATE SET
         "srNo" = EXCLUDED."srNo",
         "refDate" = EXCLUDED."refDate",
         "productSku" = EXCLUDED."productSku",
         "refParty" = EXCLUDED."refParty",
         "stockQty" = EXCLUDED."stockQty",
         "partyName" = EXCLUDED."partyName",
         "refSource" = EXCLUDED."refSource",
         "status" = CASE WHEN EXCLUDED."status" = 'Dispatched' THEN 'Dispatched' ELSE "ReadyToDispatch"."status" END,
         "updatedAt" = CURRENT_TIMESTAMP`,
      crypto.randomUUID(),
      userId,
      sourceKey,
      String(sm.id),
      String(sm.batchId || "-"),
      Number.isNaN(refDate.getTime()) ? new Date() : refDate,
      String(sm.productSku || "-"),
      String(sm.companyName || sm.brand || ""),
      qty,
      String(sm.companyName || "-"),
      preStatus,
      preStatus === "Dispatched" ? new Date() : null
    );
  }

  if (activeKeys.length === 0) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "ReadyToDispatch" WHERE "userId" = $1`,
      userId
    );
  } else {
    const placeholders = activeKeys.map((_, idx) => `$${idx + 2}`).join(", ");
    await prisma.$executeRawUnsafe(
      `DELETE FROM "ReadyToDispatch" WHERE "userId" = $1 AND "sourceKey" NOT IN (${placeholders})`,
      userId,
      ...activeKeys
    );
  }

  const rows = await prisma.$queryRawUnsafe(
    `SELECT ${RTD_COLS}
     FROM "ReadyToDispatch"
     WHERE "userId" = $1
     ORDER BY "refDate" DESC NULLS LAST, "createdAt" DESC`,
    userId
  );

  const records = (Array.isArray(rows) ? rows : []).map((r) => ({
    ...r,
    stockQty: Number(r.stockQty || 0),
  }));

  const summary = records.reduce(
    (acc, r) => {
      acc.totalCount += 1;
      acc.totalStockQty += r.stockQty;
      if (r.status === "Dispatched") {
        acc.dispatchedCount += 1;
      } else {
        acc.readyCount += 1;
      }
      return acc;
    },
    { totalCount: 0, readyCount: 0, dispatchedCount: 0, totalStockQty: 0 }
  );

  return { records, summary };
}

export async function dispatchReadyItemsRepo(userId, ids = [], action = "dispatch") {
  await ensureReadyToDispatchTable();
  const cleanIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean)));
  if (!cleanIds.length) {
    const err = new Error("Select at least one item to dispatch.");
    err.statusCode = 400;
    throw err;
  }

  const nextStatus = action === "revert" ? "Ready" : "Dispatched";
  const placeholders = cleanIds.map((_, idx) => `$${idx + 3}`).join(", ");
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "ReadyToDispatch"
     SET "status" = $2,
         "dispatchedAt" = CASE WHEN $2 = 'Dispatched' THEN CURRENT_TIMESTAMP ELSE NULL END,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "userId" = $1 AND "id" IN (${placeholders})
     RETURNING ${RTD_COLS}`,
    userId,
    nextStatus,
    ...cleanIds
  );

  // Sync SetMaking status if any SetMaking items were dispatched
  for (const row of Array.isArray(updated) ? updated : []) {
    if (row.sourceType === "SetMaking" && row.sourceId) {
      await prisma.$executeRawUnsafe(
        `UPDATE "SetMaking"
         SET "status" = CASE WHEN $3 = 'Dispatched' THEN 'Dispatched' ELSE 'Partial' END,
             "updatedAt" = CURRENT_TIMESTAMP
         WHERE "id" = $1 AND "userId" = $2`,
        row.sourceId,
        userId,
        nextStatus
      ).catch(() => {});
    }
  }

  return syncAndGetReadyToDispatchRepo(userId);
}
