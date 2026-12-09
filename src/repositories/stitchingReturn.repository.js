import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureStitchingReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StitchingReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "sprNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "processName" TEXT NOT NULL DEFAULT 'Stitching',
      "partyChallanNo" TEXT NOT NULL DEFAULT '',
      "processRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnMode" TEXT NOT NULL DEFAULT 'By Manual',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundleCount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StitchingReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StitchingReturn_userId_idx"
    ON "StitchingReturn" ("userId")
  `);
  tableEnsured = true;
}

const SR_SELECT_COLS = `
  "id", "userId", "sprNo", "returnDate",
  "worksiteType", "processName", "partyChallanNo", "processRate", "returnMode",
  "lotNo", "productSku",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "bundles", "bundleCount", "returnQty", "shortQty", "totalAmount",
  "remarks", "preparedBy", "checkedBy", "status",
  "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextSprNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `SR/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "sprNo" FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.sprNo || "");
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

function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

const DEFAULT_PROCESS_OPTIONS = [
  "Stitching",
  "Single Needle",
  "Overlock",
  "Flatlock",
  "Kaj / Button",
  "Thread Cutting",
];

export async function getStitchingReturnsRepo(userId) {
  await ensureStitchingReturnTable();

  const [
    returns,
    nextSprNo,
    parties,
    lots,
    stitchingIssues,
    preparedBy,
    userRows,
  ] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${SR_SELECT_COLS} FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    computeNextSprNo(userId),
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
      `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "sizeDetails", "partyName", "status", "startDate", "createdAt"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "spiNo", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "lots", "bundles", "bundleCount", "qty", "status"
       FROM "StitchingIssue"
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

  const returnList = Array.isArray(returns) ? returns : [];
  const processSet = new Set(DEFAULT_PROCESS_OPTIONS);
  for (const row of returnList) {
    if (row.processName && String(row.processName).trim()) {
      processSet.add(String(row.processName).trim());
    }
  }
  for (const iss of stitchingIssues) {
    if (iss.processName && String(iss.processName).trim()) {
      processSet.add(String(iss.processName).trim());
    }
  }

  const users = userRows
    .map((u) => ({
      id: u.id,
      name: String(u.fullName || u.username || u.email || "").trim(),
    }))
    .filter((u) => u.name);

  return {
    returns: returnList,
    nextSprNo,
    parties,
    lots,
    stitchingIssues,
    processOptions: Array.from(processSet),
    preparedBy,
    users,
  };
}

export async function createStitchingReturnRepo(userId, payload) {
  await ensureStitchingReturnTable();

  const id = crypto.randomUUID();
  const sprNo =
    payload.sprNo && String(payload.sprNo).trim()
      ? String(payload.sprNo).trim()
      : await computeNextSprNo(userId);

  const returnDate = parseDateOrNull(payload.returnDate) || new Date();
  const worksiteType = String(payload.worksiteType || "In House").trim() || "In House";
  const processName = String(payload.processName || "Stitching").trim() || "Stitching";
  const partyChallanNo = String(payload.partyChallanNo || "").trim();
  const processRate = Number(payload.processRate) || 0;
  const returnMode = String(payload.returnMode || "By Manual").trim() || "By Manual";

  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];

  const derivedLotNo =
    String(payload.lotNo || "").trim() ||
    String(lots[0]?.lotNo || bundles[0]?.lotNo || "").trim();
  const derivedProductSku =
    String(payload.productSku || "").trim() ||
    String(lots[0]?.productSku || bundles[0]?.productSku || "").trim();

  const bundleCount =
    Number.isFinite(Number(payload.bundleCount)) && Number(payload.bundleCount) >= 0
      ? Number(payload.bundleCount)
      : bundles.length;

  const computedReturnQty = bundles.reduce((acc, b) => acc + (Number(b?.returnQty) || 0), 0);
  const computedShortQty = bundles.reduce((acc, b) => acc + (Number(b?.shortQty) || 0), 0);
  const computedTotalAmount = bundles.reduce((acc, b) => acc + (Number(b?.amount) || 0), 0);

  const returnQty =
    Number.isFinite(Number(payload.returnQty)) && Number(payload.returnQty) >= 0
      ? Number(payload.returnQty)
      : computedReturnQty;
  const shortQty =
    Number.isFinite(Number(payload.shortQty)) && Number(payload.shortQty) >= 0
      ? Number(payload.shortQty)
      : computedShortQty;
  const totalAmount =
    Number.isFinite(Number(payload.totalAmount)) && Number(payload.totalAmount) >= 0
      ? Number(payload.totalAmount)
      : computedTotalAmount;

  const preparedByDefault = await fetchPreparedBySafely(userId);
  const preparedBy = String(payload.preparedBy || preparedByDefault || "").trim();
  const checkedBy = String(payload.checkedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || "Open").trim() || "Open";

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "StitchingReturn" (
      "id", "userId", "sprNo", "returnDate",
      "worksiteType", "processName", "partyChallanNo", "processRate", "returnMode",
      "lotNo", "productSku",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "bundles", "bundleCount", "returnQty", "shortQty", "totalAmount",
      "remarks", "preparedBy", "checkedBy", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, $8, $9,
      $10, $11,
      $12, $13, $14, $15, $16,
      $17::jsonb, $18::jsonb, $19, $20, $21, $22,
      $23, $24, $25, $26,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${SR_SELECT_COLS}`,
    id,
    userId,
    sprNo,
    returnDate,
    worksiteType,
    processName,
    partyChallanNo,
    processRate,
    returnMode,
    derivedLotNo,
    derivedProductSku,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName) : null,
    payload.partyMobile ? String(payload.partyMobile) : null,
    payload.partyAddress ? String(payload.partyAddress) : null,
    payload.partyGstin ? String(payload.partyGstin) : null,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    bundleCount,
    returnQty,
    shortQty,
    totalAmount,
    remarks,
    preparedBy,
    checkedBy,
    status
  );

  return Array.isArray(inserted) ? inserted[0] : inserted;
}

export async function updateStitchingReturnRepo(userId, id, payload) {
  await ensureStitchingReturnTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${SR_SELECT_COLS} FROM "StitchingReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Stitching Return not found");
    err.statusCode = 404;
    throw err;
  }
  const cur = existing[0];

  const sprNo = payload.sprNo !== undefined ? String(payload.sprNo).trim() : cur.sprNo;
  const returnDate =
    payload.returnDate !== undefined
      ? parseDateOrNull(payload.returnDate) || cur.returnDate
      : cur.returnDate;
  const worksiteType =
    payload.worksiteType !== undefined ? String(payload.worksiteType).trim() : cur.worksiteType;
  const processName =
    payload.processName !== undefined ? String(payload.processName).trim() : cur.processName;
  const partyChallanNo =
    payload.partyChallanNo !== undefined ? String(payload.partyChallanNo).trim() : cur.partyChallanNo;
  const processRate =
    payload.processRate !== undefined ? Number(payload.processRate) || 0 : cur.processRate;
  const returnMode =
    payload.returnMode !== undefined ? String(payload.returnMode).trim() : cur.returnMode;

  const lots = payload.lots !== undefined ? (Array.isArray(payload.lots) ? payload.lots : []) : cur.lots;
  const bundles =
    payload.bundles !== undefined ? (Array.isArray(payload.bundles) ? payload.bundles : []) : cur.bundles;

  const lotNo =
    payload.lotNo !== undefined
      ? String(payload.lotNo).trim()
      : String(lots[0]?.lotNo || bundles[0]?.lotNo || cur.lotNo || "").trim();
  const productSku =
    payload.productSku !== undefined
      ? String(payload.productSku).trim()
      : String(lots[0]?.productSku || bundles[0]?.productSku || cur.productSku || "").trim();

  const bundleCount =
    payload.bundleCount !== undefined ? Number(payload.bundleCount) || 0 : bundles.length;
  const returnQty =
    payload.returnQty !== undefined
      ? Number(payload.returnQty) || 0
      : bundles.reduce((acc, b) => acc + (Number(b?.returnQty) || 0), 0);
  const shortQty =
    payload.shortQty !== undefined
      ? Number(payload.shortQty) || 0
      : bundles.reduce((acc, b) => acc + (Number(b?.shortQty) || 0), 0);
  const totalAmount =
    payload.totalAmount !== undefined
      ? Number(payload.totalAmount) || 0
      : bundles.reduce((acc, b) => acc + (Number(b?.amount) || 0), 0);

  const partyId = payload.partyId !== undefined ? (payload.partyId ? String(payload.partyId) : null) : cur.partyId;
  const partyName = payload.partyName !== undefined ? (payload.partyName ? String(payload.partyName) : null) : cur.partyName;
  const partyMobile = payload.partyMobile !== undefined ? (payload.partyMobile ? String(payload.partyMobile) : null) : cur.partyMobile;
  const partyAddress = payload.partyAddress !== undefined ? (payload.partyAddress ? String(payload.partyAddress) : null) : cur.partyAddress;
  const partyGstin = payload.partyGstin !== undefined ? (payload.partyGstin ? String(payload.partyGstin) : null) : cur.partyGstin;

  const remarks = payload.remarks !== undefined ? String(payload.remarks).trim() : cur.remarks;
  const preparedBy = payload.preparedBy !== undefined ? String(payload.preparedBy).trim() : cur.preparedBy;
  const checkedBy = payload.checkedBy !== undefined ? String(payload.checkedBy).trim() : cur.checkedBy;
  const status = payload.status !== undefined ? String(payload.status).trim() : cur.status;

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "StitchingReturn" SET
      "sprNo" = $3,
      "returnDate" = $4,
      "worksiteType" = $5,
      "processName" = $6,
      "partyChallanNo" = $7,
      "processRate" = $8,
      "returnMode" = $9,
      "lotNo" = $10,
      "productSku" = $11,
      "partyId" = $12,
      "partyName" = $13,
      "partyMobile" = $14,
      "partyAddress" = $15,
      "partyGstin" = $16,
      "lots" = $17::jsonb,
      "bundles" = $18::jsonb,
      "bundleCount" = $19,
      "returnQty" = $20,
      "shortQty" = $21,
      "totalAmount" = $22,
      "remarks" = $23,
      "preparedBy" = $24,
      "checkedBy" = $25,
      "status" = $26,
      "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${SR_SELECT_COLS}`,
    id,
    userId,
    sprNo,
    returnDate,
    worksiteType,
    processName,
    partyChallanNo,
    processRate,
    returnMode,
    lotNo,
    productSku,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    bundleCount,
    returnQty,
    shortQty,
    totalAmount,
    remarks,
    preparedBy,
    checkedBy,
    status
  );

  return Array.isArray(updated) ? updated[0] : updated;
}

export async function deleteStitchingReturnRepo(userId, id) {
  await ensureStitchingReturnTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "StitchingReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Stitching Return not found");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
