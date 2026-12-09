import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureStitchingReturnDeskTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StitchingReturnDesk" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "deskNo" TEXT NOT NULL,
      "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "scanMode" TEXT NOT NULL DEFAULT 'Receive',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "bundles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Completed',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StitchingReturnDesk_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StitchingReturnDesk_userId_idx"
    ON "StitchingReturnDesk" ("userId")
  `);
  tableEnsured = true;
}

const SRD_SELECT_COLS = `
  "id", "userId", "deskNo", "entryDate", "scanMode",
  "lotNo", "productSku", "partyId", "partyName",
  "bundles", "receivedQty", "shortQty", "remarks",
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
  const prefix = `SRD/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "deskNo" FROM "StitchingReturnDesk" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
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

export async function getStitchingReturnDeskRepo(userId) {
  await ensureStitchingReturnDeskTable();

  const [records, nextDeskNo, stitchingIssues, stitchingReturns, preparedBy] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${SRD_SELECT_COLS} FROM "StitchingReturnDesk" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextDeskNo(userId),
      safeQuery(
        `SELECT "id", "spiNo", "issueDate", "lotNo", "productSku", "partyId", "partyName", "bundles", "qty", "status"
         FROM "StitchingIssue"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "id", "sprNo", "lotNo", "bundles", "returnQty", "shortQty"
         FROM "StitchingReturn"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      fetchPreparedBySafely(userId),
    ]);

  return {
    records: Array.isArray(records) ? records : [],
    nextDeskNo,
    stitchingIssues,
    stitchingReturns,
    preparedBy,
  };
}

export async function createStitchingReturnDeskRepo(userId, payload) {
  await ensureStitchingReturnDeskTable();

  const id = crypto.randomUUID();
  const deskNo =
    payload.deskNo && String(payload.deskNo).trim()
      ? String(payload.deskNo).trim()
      : await computeNextDeskNo(userId);

  const entryDate = payload.entryDate ? new Date(payload.entryDate) : new Date();
  const validDate = Number.isNaN(entryDate.getTime()) ? new Date() : entryDate;
  const scanMode = String(payload.scanMode || "Receive").trim() || "Receive";
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];
  const lotNo =
    String(payload.lotNo || "").trim() ||
    Array.from(new Set(bundles.map((b) => String(b?.lotNo || "").trim()).filter(Boolean))).join(", ");
  const productSku =
    String(payload.productSku || "").trim() ||
    String(bundles[0]?.productSku || "").trim();

  const receivedQty =
    Number.isFinite(Number(payload.receivedQty))
      ? Number(payload.receivedQty)
      : bundles.reduce((s, b) => s + (Number(b?.receivedQty) || 0), 0);
  const shortQty =
    Number.isFinite(Number(payload.shortQty))
      ? Number(payload.shortQty)
      : bundles.reduce((s, b) => s + (Number(b?.shortQty) || 0), 0);

  const preparedByDefault = await fetchPreparedBySafely(userId);
  const preparedBy = String(payload.preparedBy || preparedByDefault || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || (shortQty > 0 ? "Partial" : "Completed")).trim();

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "StitchingReturnDesk" (
      "id", "userId", "deskNo", "entryDate", "scanMode",
      "lotNo", "productSku", "partyId", "partyName",
      "bundles", "receivedQty", "shortQty", "remarks",
      "preparedBy", "status", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9,
      $10::jsonb, $11, $12, $13,
      $14, $15, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${SRD_SELECT_COLS}`,
    id,
    userId,
    deskNo,
    validDate,
    scanMode,
    lotNo,
    productSku,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName) : null,
    JSON.stringify(bundles),
    receivedQty,
    shortQty,
    remarks,
    preparedBy,
    status
  );

  return Array.isArray(inserted) ? inserted[0] : inserted;
}

export async function deleteStitchingReturnDeskRepo(userId, id) {
  await ensureStitchingReturnDeskTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "StitchingReturnDesk" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Return Desk record not found");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
