import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensurePreStitchingIssueTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreStitchingIssue" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "psiNo" TEXT NOT NULL,
      "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expDate" TIMESTAMP(3),
      "worksiteType" TEXT NOT NULL DEFAULT 'Out Side',
      "processName" TEXT NOT NULL DEFAULT 'Pintex-26 Line',
      "issueMode" TEXT NOT NULL DEFAULT 'Manual',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "materials" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundleCount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "issueBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PreStitchingIssue_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingIssue" ADD COLUMN IF NOT EXISTS "materials" JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingIssue" ADD COLUMN IF NOT EXISTS "issueBy" TEXT NOT NULL DEFAULT ''
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingIssue" ADD COLUMN IF NOT EXISTS "checkedBy" TEXT NOT NULL DEFAULT ''
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PreStitchingIssue_userId_idx" ON "PreStitchingIssue" ("userId")
  `);
  tableEnsured = true;
}

const PSI_SELECT_COLS = `
  "id", "userId", "psiNo", "issueDate", "expDate",
  "worksiteType", "processName", "issueMode",
  "lotNo", "productSku",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "bundles", "materials", "bundleCount", "qty",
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

async function computeNextPsiNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `PSI/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "psiNo" FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.psiNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function fetchLotsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "sizeDetails", "partyName", "status", "startDate", "createdAt"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchPartiesSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address",
              COALESCE("gstin", '') AS "gstin"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchCuttingReturnsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "cprNo", "returnDate", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "lots", "bundles", "bundleCount", "returnQty", "cuttingOrderStatus"
       FROM "CuttingReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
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

async function fetchUsersSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC`,
      userId
    );
    return (Array.isArray(rows) ? rows : []).map((u) => ({
      id: u.id,
      name: String(u.fullName || u.username || u.email || "").trim(),
    })).filter((u) => u.name);
  } catch {
    return [];
  }
}

async function fetchCuttingOrdersSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "orderNo", "lotNo", "productSku", "items", "partyName", "status"
       FROM "CuttingOrder"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

const DEFAULT_PROCESS_OPTIONS = [
  "Pintex-26 Line",
  "Stitching",
  "Kaj Button",
  "Overlock",
  "Fusing",
  "Thread Cutting",
];

function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function getPreStitchingIssuesRepo(userId) {
  await ensurePreStitchingIssueTable();

  const [issues, nextPsiNo, parties, lots, cuttingReturns, cuttingOrders, preparedBy, users] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${PSI_SELECT_COLS} FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextPsiNo(userId),
      fetchPartiesSafely(userId),
      fetchLotsSafely(userId),
      fetchCuttingReturnsSafely(userId),
      fetchCuttingOrdersSafely(userId),
      fetchPreparedBySafely(userId),
      fetchUsersSafely(userId),
    ]);

  const issueList = Array.isArray(issues) ? issues : [];
  const processSet = new Set(DEFAULT_PROCESS_OPTIONS);
  for (const row of issueList) {
    if (row.processName && String(row.processName).trim()) {
      processSet.add(String(row.processName).trim());
    }
  }

  return {
    issues: issueList,
    nextPsiNo,
    parties,
    lots,
    cuttingReturns,
    cuttingOrders,
    processOptions: Array.from(processSet),
    preparedBy,
    users,
  };
}

export async function createPreStitchingIssueRepo(userId, payload) {
  await ensurePreStitchingIssueTable();

  const id = crypto.randomUUID();
  const psiNo =
    payload.psiNo && String(payload.psiNo).trim()
      ? String(payload.psiNo).trim()
      : await computeNextPsiNo(userId);

  const issueDate = parseDateOrNull(payload.issueDate) || new Date();
  const expDate = parseDateOrNull(payload.expDate);
  const worksiteType = String(payload.worksiteType || "Out Side").trim() || "Out Side";
  const processName = String(payload.processName || "Pintex-26 Line").trim() || "Pintex-26 Line";
  const issueMode = String(payload.issueMode || "Manual").trim() || "Manual";

  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];
  const materials = Array.isArray(payload.materials) ? payload.materials : [];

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

  const computedQtyFromBundles = bundles.reduce((acc, b) => acc + (Number(b?.qty) || 0), 0);
  const computedQtyFromLots = lots.reduce((acc, l) => acc + (Number(l?.qty) || 0), 0);
  const qty =
    Number.isFinite(Number(payload.qty)) && Number(payload.qty) > 0
      ? Number(payload.qty)
      : computedQtyFromBundles > 0
      ? computedQtyFromBundles
      : computedQtyFromLots;

  const preparedByDefault = await fetchPreparedBySafely(userId);
  const preparedBy = String(payload.preparedBy || preparedByDefault || "").trim();
  const issueBy = String(payload.issueBy || "").trim();
  const checkedBy = String(payload.checkedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || "Open").trim() || "Open";

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "PreStitchingIssue" (
      "id", "userId", "psiNo", "issueDate", "expDate",
      "worksiteType", "processName", "issueMode",
      "lotNo", "productSku",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "bundles", "materials", "bundleCount", "qty",
      "remarks", "preparedBy", "issueBy", "checkedBy", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8,
      $9, $10,
      $11, $12, $13, $14, $15,
      $16::jsonb, $17::jsonb, $18::jsonb, $19, $20,
      $21, $22, $23, $24, $25,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${PSI_SELECT_COLS}`,
    id,
    userId,
    psiNo,
    issueDate,
    expDate,
    worksiteType,
    processName,
    issueMode,
    derivedLotNo,
    derivedProductSku,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName) : null,
    payload.partyMobile ? String(payload.partyMobile) : null,
    payload.partyAddress ? String(payload.partyAddress) : null,
    payload.partyGstin ? String(payload.partyGstin) : null,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    JSON.stringify(materials),
    bundleCount,
    qty,
    remarks,
    preparedBy,
    issueBy,
    checkedBy,
    status
  );

  return Array.isArray(inserted) ? inserted[0] : inserted;
}

export async function updatePreStitchingIssueRepo(userId, id, payload) {
  await ensurePreStitchingIssueTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${PSI_SELECT_COLS} FROM "PreStitchingIssue" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Pre Stitching Issue not found");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];

  const psiNo =
    payload.psiNo !== undefined && String(payload.psiNo).trim()
      ? String(payload.psiNo).trim()
      : current.psiNo;
  const issueDate =
    payload.issueDate !== undefined ? parseDateOrNull(payload.issueDate) || current.issueDate : current.issueDate;
  const expDate =
    payload.expDate !== undefined ? parseDateOrNull(payload.expDate) : current.expDate;
  const worksiteType =
    payload.worksiteType !== undefined ? String(payload.worksiteType || "Out Side").trim() : current.worksiteType;
  const processName =
    payload.processName !== undefined ? String(payload.processName || "").trim() : current.processName;
  const issueMode =
    payload.issueMode !== undefined ? String(payload.issueMode || "Manual").trim() : current.issueMode;

  const lots = Array.isArray(payload.lots) ? payload.lots : current.lots || [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : current.bundles || [];
  const materials = Array.isArray(payload.materials) ? payload.materials : current.materials || [];

  const lotNo =
    payload.lotNo !== undefined
      ? String(payload.lotNo || "").trim()
      : String(lots[0]?.lotNo || bundles[0]?.lotNo || current.lotNo || "").trim();
  const productSku =
    payload.productSku !== undefined
      ? String(payload.productSku || "").trim()
      : String(lots[0]?.productSku || bundles[0]?.productSku || current.productSku || "").trim();

  const bundleCount =
    payload.bundleCount !== undefined ? Number(payload.bundleCount) || 0 : bundles.length;
  const qty =
    payload.qty !== undefined
      ? Number(payload.qty) || 0
      : bundles.reduce((acc, b) => acc + (Number(b?.qty) || 0), 0) ||
        lots.reduce((acc, l) => acc + (Number(l?.qty) || 0), 0);

  const partyId = payload.partyId !== undefined ? (payload.partyId ? String(payload.partyId) : null) : current.partyId;
  const partyName = payload.partyName !== undefined ? (payload.partyName ? String(payload.partyName) : null) : current.partyName;
  const partyMobile = payload.partyMobile !== undefined ? (payload.partyMobile ? String(payload.partyMobile) : null) : current.partyMobile;
  const partyAddress = payload.partyAddress !== undefined ? (payload.partyAddress ? String(payload.partyAddress) : null) : current.partyAddress;
  const partyGstin = payload.partyGstin !== undefined ? (payload.partyGstin ? String(payload.partyGstin) : null) : current.partyGstin;
  const remarks = payload.remarks !== undefined ? String(payload.remarks || "").trim() : current.remarks;
  const preparedBy = payload.preparedBy !== undefined ? String(payload.preparedBy || "").trim() : current.preparedBy;
  const issueBy = payload.issueBy !== undefined ? String(payload.issueBy || "").trim() : (current.issueBy || "");
  const checkedBy = payload.checkedBy !== undefined ? String(payload.checkedBy || "").trim() : (current.checkedBy || "");
  const status = payload.status !== undefined ? String(payload.status || "Open").trim() : current.status;

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "PreStitchingIssue"
     SET
       "psiNo" = $3,
       "issueDate" = $4,
       "expDate" = $5,
       "worksiteType" = $6,
       "processName" = $7,
       "issueMode" = $8,
       "lotNo" = $9,
       "productSku" = $10,
       "partyId" = $11,
       "partyName" = $12,
       "partyMobile" = $13,
       "partyAddress" = $14,
       "partyGstin" = $15,
       "lots" = $16::jsonb,
       "bundles" = $17::jsonb,
       "materials" = $18::jsonb,
       "bundleCount" = $19,
       "qty" = $20,
       "remarks" = $21,
       "preparedBy" = $22,
       "issueBy" = $23,
       "checkedBy" = $24,
       "status" = $25,
       "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${PSI_SELECT_COLS}`,
    id,
    userId,
    psiNo,
    issueDate,
    expDate,
    worksiteType,
    processName,
    issueMode,
    lotNo,
    productSku,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    JSON.stringify(materials),
    bundleCount,
    qty,
    remarks,
    preparedBy,
    issueBy,
    checkedBy,
    status
  );

  return Array.isArray(updated) ? updated[0] : updated;
}

export async function deletePreStitchingIssueRepo(userId, id) {
  await ensurePreStitchingIssueTable();

  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "PreStitchingIssue" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Pre Stitching Issue not found");
    err.statusCode = 404;
    throw err;
  }
  return { id };
}
