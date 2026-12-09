import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureSubStitchingReadyToReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SubStitchingReadyToReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "srNo" TEXT NOT NULL,
      "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expDate" TIMESTAMP(3),
      "recordType" TEXT NOT NULL DEFAULT 'Return',
      "entryMode" TEXT NOT NULL DEFAULT 'Manual',
      "processName" TEXT NOT NULL DEFAULT 'Sub Stitching',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "masterId" TEXT,
      "masterName" TEXT,
      "masterMobile" TEXT,
      "masterAddress" TEXT,
      "workerId" TEXT,
      "workerName" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "issueBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Ready',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SubStitchingReadyToReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "SubStitchingReadyToReturn_userId_idx"
    ON "SubStitchingReadyToReturn" ("userId")
  `);
  tableEnsured = true;
}

const SSRTR_SELECT_COLS = `
  "id", "userId", "srNo", "entryDate", "expDate",
  "recordType", "entryMode", "processName",
  "lotNo", "productSku",
  "masterId", "masterName", "masterMobile", "masterAddress",
  "workerId", "workerName",
  "lots", "bundles",
  "issueQty", "receivedQty", "shortQty",
  "remarks", "preparedBy", "issueBy", "checkedBy", "status",
  "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextSrNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `SSRTR/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "srNo" FROM "SubStitchingReadyToReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.srNo || "");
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
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    );
    if (Array.isArray(rows) && rows[0]) {
      return String(rows[0].fullName || rows[0].username || rows[0].email || "").trim();
    }
    return "";
  } catch {
    return "";
  }
}

export async function listSubStitchingReadyToReturnRepo(userId) {
  await ensureSubStitchingReadyToReturnTable();

  const [
    records,
    nextSrNo,
    parties,
    stitchingIssues,
    subStitchingRecords,
    lots,
    preparedBy,
    userRows,
  ] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${SSRTR_SELECT_COLS} FROM "SubStitchingReadyToReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    computeNextSrNo(userId),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address",
              COALESCE("gstin", '') AS "gstin"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "spiNo", "issueDate", "lotNo", "productSku", "partyId", "partyName", "lots", "bundles", "qty", "status"
       FROM "StitchingIssue"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "srNo", "lotNo", "productSku", "masterId", "masterName", "lots", "bundles", "issueQty", "receivedQty", "shortQty"
       FROM "SubStitchingIssueReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "partyName", "status"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    fetchPreparedBySafely(userId),
    safeQuery(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC`,
      userId
    ),
  ]);

  const users = userRows
    .map((u) => ({
      id: u.id,
      name: String(u.fullName || u.username || u.email || "").trim(),
    }))
    .filter((u) => u.name);

  return {
    records,
    nextSrNo,
    parties,
    stitchingIssues,
    subStitchingRecords,
    lots,
    preparedBy,
    users,
  };
}

export async function createSubStitchingReadyToReturnRepo(userId, payload) {
  await ensureSubStitchingReadyToReturnTable();

  const srNo =
    String(payload.srNo || "").trim() || (await computeNextSrNo(userId));
  const entryDate = payload.entryDate ? new Date(payload.entryDate) : new Date();
  const expDate = payload.expDate ? new Date(payload.expDate) : null;
  const recordType = String(payload.recordType || "Return").trim() || "Return";
  const entryMode = String(payload.entryMode || "Manual").trim() || "Manual";
  const processName =
    String(payload.processName || "Sub Stitching").trim() || "Sub Stitching";

  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];

  const lotNo =
    String(payload.lotNo || "").trim() ||
    lots.map((l) => String(l?.lotNo || "").trim()).filter(Boolean).join(", ");
  const productSku =
    String(payload.productSku || "").trim() ||
    lots.map((l) => String(l?.productSku || "").trim()).filter(Boolean).join(", ");

  const issueQty = Number(
    payload.issueQty ??
      bundles.reduce((acc, b) => acc + Number(b?.issueQty || 0), 0)
  );
  const receivedQty = Number(
    payload.receivedQty ??
      bundles.reduce((acc, b) => acc + Number(b?.receivedQty || 0), 0)
  );
  const shortQty = Number(
    payload.shortQty ??
      bundles.reduce((acc, b) => acc + Number(b?.shortQty || 0), 0)
  );

  const preparedBy =
    String(payload.preparedBy || "").trim() ||
    (await fetchPreparedBySafely(userId));

  const id = crypto.randomUUID();

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "SubStitchingReadyToReturn" (
      "id", "userId", "srNo", "entryDate", "expDate",
      "recordType", "entryMode", "processName",
      "lotNo", "productSku",
      "masterId", "masterName", "masterMobile", "masterAddress",
      "workerId", "workerName",
      "lots", "bundles",
      "issueQty", "receivedQty", "shortQty",
      "remarks", "preparedBy", "issueBy", "checkedBy", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8,
      $9, $10,
      $11, $12, $13, $14,
      $15, $16,
      $17::jsonb, $18::jsonb,
      $19, $20, $21,
      $22, $23, $24, $25, $26,
      NOW(), NOW()
    )
    RETURNING ${SSRTR_SELECT_COLS}`,
    id,
    userId,
    srNo,
    entryDate,
    expDate,
    recordType,
    entryMode,
    processName,
    lotNo,
    productSku,
    payload.masterId ? String(payload.masterId) : null,
    payload.masterName ? String(payload.masterName).trim() : null,
    payload.masterMobile ? String(payload.masterMobile).trim() : null,
    payload.masterAddress ? String(payload.masterAddress).trim() : null,
    payload.workerId ? String(payload.workerId) : null,
    payload.workerName ? String(payload.workerName).trim() : null,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    issueQty,
    receivedQty,
    shortQty,
    String(payload.remarks || "").trim(),
    preparedBy,
    String(payload.issueBy || "").trim(),
    String(payload.checkedBy || "").trim(),
    String(payload.status || "Ready").trim() || "Ready"
  );

  return rows[0];
}

export async function updateSubStitchingReadyToReturnRepo(userId, id, payload) {
  await ensureSubStitchingReadyToReturnTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${SSRTR_SELECT_COLS} FROM "SubStitchingReadyToReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!existing || existing.length === 0) {
    const err = new Error("Ready to return record not found.");
    err.statusCode = 404;
    throw err;
  }

  const cur = existing[0];
  const lots = Array.isArray(payload.lots) ? payload.lots : cur.lots || [];
  const bundles = Array.isArray(payload.bundles)
    ? payload.bundles
    : cur.bundles || [];

  const lotNo =
    payload.lotNo !== undefined
      ? String(payload.lotNo || "").trim()
      : lots.map((l) => String(l?.lotNo || "").trim()).filter(Boolean).join(", ");
  const productSku =
    payload.productSku !== undefined
      ? String(payload.productSku || "").trim()
      : lots.map((l) => String(l?.productSku || "").trim()).filter(Boolean).join(", ");

  const issueQty = Number(
    payload.issueQty ??
      bundles.reduce((acc, b) => acc + Number(b?.issueQty || 0), 0)
  );
  const receivedQty = Number(
    payload.receivedQty ??
      bundles.reduce((acc, b) => acc + Number(b?.receivedQty || 0), 0)
  );
  const shortQty = Number(
    payload.shortQty ??
      bundles.reduce((acc, b) => acc + Number(b?.shortQty || 0), 0)
  );

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "SubStitchingReadyToReturn" SET
      "srNo" = $3,
      "entryDate" = $4,
      "expDate" = $5,
      "recordType" = $6,
      "entryMode" = $7,
      "processName" = $8,
      "lotNo" = $9,
      "productSku" = $10,
      "masterId" = $11,
      "masterName" = $12,
      "masterMobile" = $13,
      "masterAddress" = $14,
      "workerId" = $15,
      "workerName" = $16,
      "lots" = $17::jsonb,
      "bundles" = $18::jsonb,
      "issueQty" = $19,
      "receivedQty" = $20,
      "shortQty" = $21,
      "remarks" = $22,
      "preparedBy" = $23,
      "issueBy" = $24,
      "checkedBy" = $25,
      "status" = $26,
      "updatedAt" = NOW()
    WHERE "id" = $1 AND "userId" = $2
    RETURNING ${SSRTR_SELECT_COLS}`,
    id,
    userId,
    String(payload.srNo || cur.srNo).trim(),
    payload.entryDate ? new Date(payload.entryDate) : cur.entryDate,
    payload.expDate !== undefined
      ? payload.expDate
        ? new Date(payload.expDate)
        : null
      : cur.expDate,
    String(payload.recordType ?? cur.recordType ?? "Return").trim(),
    String(payload.entryMode ?? cur.entryMode ?? "Manual").trim(),
    String(payload.processName ?? cur.processName ?? "Sub Stitching").trim(),
    lotNo,
    productSku,
    payload.masterId !== undefined
      ? payload.masterId
        ? String(payload.masterId)
        : null
      : cur.masterId,
    payload.masterName !== undefined
      ? payload.masterName
        ? String(payload.masterName).trim()
        : null
      : cur.masterName,
    payload.masterMobile !== undefined
      ? payload.masterMobile
        ? String(payload.masterMobile).trim()
        : null
      : cur.masterMobile,
    payload.masterAddress !== undefined
      ? payload.masterAddress
        ? String(payload.masterAddress).trim()
        : null
      : cur.masterAddress,
    payload.workerId !== undefined
      ? payload.workerId
        ? String(payload.workerId)
        : null
      : cur.workerId,
    payload.workerName !== undefined
      ? payload.workerName
        ? String(payload.workerName).trim()
        : null
      : cur.workerName,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    issueQty,
    receivedQty,
    shortQty,
    String(payload.remarks ?? cur.remarks ?? "").trim(),
    String(payload.preparedBy ?? cur.preparedBy ?? "").trim(),
    String(payload.issueBy ?? cur.issueBy ?? "").trim(),
    String(payload.checkedBy ?? cur.checkedBy ?? "").trim(),
    String(payload.status ?? cur.status ?? "Ready").trim()
  );

  return rows[0];
}

export async function deleteSubStitchingReadyToReturnRepo(userId, id) {
  await ensureSubStitchingReadyToReturnTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "SubStitchingReadyToReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!rows || rows.length === 0) {
    const err = new Error("Ready to return record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { id: rows[0].id };
}
