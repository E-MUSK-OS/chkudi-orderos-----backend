import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureFinishingReturnDeskTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "FinishingReturnDesk" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "deskNo" TEXT NOT NULL,
      "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "scanMode" TEXT NOT NULL DEFAULT 'Receive',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "processName" TEXT NOT NULL DEFAULT 'Finishing',
      "partyId" TEXT,
      "partyName" TEXT,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Completed',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FinishingReturnDesk_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "FinishingReturnDesk_userId_idx" ON "FinishingReturnDesk" ("userId")`
  );
  tableEnsured = true;
}

const FRD_SELECT_COLS = `
  "id", "userId", "deskNo", "entryDate", "scanMode",
  "lotNo", "productSku", "processName", "partyId", "partyName",
  "items", "receivedQty", "shortQty", "remarks",
  "preparedBy", "status", "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextDeskNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `FRD/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "deskNo" FROM "FinishingReturnDesk" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.deskNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchPreparedBySafely(userId) {
  const rows = await safeQuery(
    `SELECT "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
    userId
  );
  if (rows[0]) {
    return String(rows[0].fullName || rows[0].username || rows[0].email || "").trim();
  }
  return "";
}

export async function getFinishingReturnDeskRepo(userId) {
  await ensureFinishingReturnDeskTable();

  const [records, nextDeskNo, finishingIssues, finishingReturns, preparedBy] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${FRD_SELECT_COLS} FROM "FinishingReturnDesk" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextDeskNo(userId),
      safeQuery(
        `SELECT "id", "fpiNo", "issueDate", "lotNo", "productSku", "processName", "partyId", "partyName", "pcsDetails", "qty", "status"
         FROM "FinishingPcsIssue"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "id", "fprNo", "returnDate", "issueId", "issueNo", "lotNo", "productSku", "processName", "partyId", "partyName", "pcsDetails", "returnQty", "shortQty", "stockInQty", "status"
         FROM "FinishingReturn"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      fetchPreparedBySafely(userId),
    ]);

  return {
    records: Array.isArray(records) ? records : [],
    nextDeskNo,
    finishingIssues,
    finishingReturns,
    preparedBy,
  };
}

export async function createFinishingReturnDeskRepo(userId, payload) {
  await ensureFinishingReturnDeskTable();

  const id = crypto.randomUUID();
  const deskNo =
    payload.deskNo && String(payload.deskNo).trim()
      ? String(payload.deskNo).trim()
      : await computeNextDeskNo(userId);

  const entryDate = payload.entryDate ? new Date(payload.entryDate) : new Date();
  const validDate = Number.isNaN(entryDate.getTime()) ? new Date() : entryDate;
  const scanMode = String(payload.scanMode || "Receive").trim() || "Receive";
  const items = Array.isArray(payload.items) ? payload.items : [];
  const lotNo =
    String(payload.lotNo || "").trim() ||
    Array.from(new Set(items.map((it) => String(it?.lotNo || "").trim()).filter(Boolean))).join(", ");
  const productSku =
    String(payload.productSku || "").trim() ||
    String(items[0]?.productSku || "").trim();
  const processName =
    String(payload.processName || "").trim() ||
    String(items[0]?.processName || "Finishing").trim();

  const receivedQty = Number.isFinite(Number(payload.receivedQty))
    ? Number(payload.receivedQty)
    : items.reduce((s, it) => s + (Number(it?.receivedQty) || 0), 0);
  const shortQty = Number.isFinite(Number(payload.shortQty))
    ? Number(payload.shortQty)
    : items.reduce((s, it) => s + (Number(it?.shortQty) || 0), 0);

  const preparedByDefault = await fetchPreparedBySafely(userId);
  const preparedBy = String(payload.preparedBy || preparedByDefault || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || (shortQty > 0 ? "Partial" : "Completed")).trim();

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "FinishingReturnDesk" (
      "id", "userId", "deskNo", "entryDate", "scanMode",
      "lotNo", "productSku", "processName", "partyId", "partyName",
      "items", "receivedQty", "shortQty", "remarks",
      "preparedBy", "status", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11::jsonb, $12, $13, $14,
      $15, $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${FRD_SELECT_COLS}`,
    id,
    userId,
    deskNo,
    validDate,
    scanMode,
    lotNo,
    productSku,
    processName,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName) : null,
    JSON.stringify(items),
    receivedQty,
    shortQty,
    remarks,
    preparedBy,
    status
  );

  return Array.isArray(inserted) ? inserted[0] : inserted;
}

export async function deleteFinishingReturnDeskRepo(userId, id) {
  await ensureFinishingReturnDeskTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "FinishingReturnDesk" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Finishing Return Desk record not found");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
