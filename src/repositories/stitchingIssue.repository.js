import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureStitchingIssueTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StitchingIssue" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "spiNo" TEXT NOT NULL,
      "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expDate" TIMESTAMP(3),
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "processName" TEXT NOT NULL DEFAULT 'Stitching',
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
      "status" TEXT NOT NULL DEFAULT 'Accepted',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StitchingIssue_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StitchingIssue_userId_idx" ON "StitchingIssue" ("userId")
  `);
  tableEnsured = true;
}

const SPI_SELECT_COLS = `
  "id", "userId", "spiNo", "issueDate", "expDate",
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

async function computeNextSpiNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `SPI/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "spiNo" FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.spiNo || "");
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

export async function listStitchingIssuesRepo(userId) {
  await ensureStitchingIssueTable();

  const [issues, nextSpiNo, lots, parties, cuttingReturns, preStitchingReturns, cuttingOrders, preparedBy, userRows] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${SPI_SELECT_COLS} FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextSpiNo(userId),
      safeQuery(
        `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "sizeDetails", "partyName", "status", "startDate", "createdAt"
         FROM "ProductionTarget"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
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
        `SELECT "id", "cprNo", "returnDate", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "lots", "bundles", "bundleCount", "returnQty", "cuttingOrderStatus"
         FROM "CuttingReturn"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "id", "psrNo", "returnDate", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "lots", "bundles", "bundleCount", "returnQty", "status"
         FROM "PreStitchingReturn"
         WHERE "userId" = $1
         ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "id", "orderNo", "lotNo", "productSku", "items", "partyName", "status"
         FROM "CuttingOrder"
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

  const users = userRows.map((u) => ({
    id: u.id,
    name: String(u.fullName || u.username || u.email || "").trim(),
  })).filter((u) => u.name);

  return {
    issues,
    nextSpiNo,
    parties,
    lots,
    cuttingReturns,
    preStitchingReturns,
    cuttingOrders,
    preparedBy,
    users,
  };
}

export async function createStitchingIssueRepo(userId, payload) {
  await ensureStitchingIssueTable();

  const spiNo =
    String(payload.spiNo || "").trim() || (await computeNextSpiNo(userId));
  const issueDate = payload.issueDate ? new Date(payload.issueDate) : new Date();
  const expDate = payload.expDate ? new Date(payload.expDate) : null;
  const worksiteType = String(payload.worksiteType || "In House").trim() || "In House";
  const processName = String(payload.processName || "Stitching").trim() || "Stitching";
  const issueMode = String(payload.issueMode || "Manual").trim() || "Manual";

  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];
  const materials = Array.isArray(payload.materials) ? payload.materials : [];

  const lotNo =
    String(payload.lotNo || "").trim() ||
    lots.map((l) => String(l?.lotNo || "").trim()).filter(Boolean).join(", ");
  const productSku =
    String(payload.productSku || "").trim() ||
    lots.map((l) => String(l?.productSku || "").trim()).filter(Boolean).join(", ");

  const bundleCount = Number(payload.bundleCount ?? bundles.length ?? 0);
  const qty = Number(
    payload.qty ??
      bundles.reduce((acc, b) => acc + Number(b?.qty || 0), 0)
  );

  const preparedBy =
    String(payload.preparedBy || "").trim() ||
    (await fetchPreparedBySafely(userId));
  const issueBy = String(payload.issueBy || "").trim();
  const checkedBy = String(payload.checkedBy || "").trim();
  const status = String(payload.status || "Accepted").trim() || "Accepted";

  const id = crypto.randomUUID();

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "StitchingIssue" (
      "id", "userId", "spiNo", "issueDate", "expDate",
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
      NOW(), NOW()
    )
    RETURNING ${SPI_SELECT_COLS}`,
    id,
    userId,
    spiNo,
    issueDate,
    expDate,
    worksiteType,
    processName,
    issueMode,
    lotNo,
    productSku,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName).trim() : null,
    payload.partyMobile ? String(payload.partyMobile).trim() : null,
    payload.partyAddress ? String(payload.partyAddress).trim() : null,
    payload.partyGstin ? String(payload.partyGstin).trim() : null,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    JSON.stringify(materials),
    bundleCount,
    qty,
    String(payload.remarks || "").trim(),
    preparedBy,
    issueBy,
    checkedBy,
    status
  );

  return rows[0];
}

export async function updateStitchingIssueRepo(userId, id, payload) {
  await ensureStitchingIssueTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${SPI_SELECT_COLS} FROM "StitchingIssue" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!existing || existing.length === 0) {
    const err = new Error("Stitching issue not found.");
    err.statusCode = 404;
    throw err;
  }

  const cur = existing[0];
  const lots = Array.isArray(payload.lots) ? payload.lots : cur.lots || [];
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : cur.bundles || [];
  const materials = Array.isArray(payload.materials)
    ? payload.materials
    : cur.materials || [];

  const lotNo =
    payload.lotNo !== undefined
      ? String(payload.lotNo || "").trim()
      : lots.map((l) => String(l?.lotNo || "").trim()).filter(Boolean).join(", ");
  const productSku =
    payload.productSku !== undefined
      ? String(payload.productSku || "").trim()
      : lots.map((l) => String(l?.productSku || "").trim()).filter(Boolean).join(", ");

  const bundleCount = Number(
    payload.bundleCount ?? bundles.length ?? cur.bundleCount ?? 0
  );
  const qty = Number(
    payload.qty ??
      bundles.reduce((acc, b) => acc + Number(b?.qty || 0), 0)
  );

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "StitchingIssue" SET
      "spiNo" = $3,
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
      "updatedAt" = NOW()
    WHERE "id" = $1 AND "userId" = $2
    RETURNING ${SPI_SELECT_COLS}`,
    id,
    userId,
    String(payload.spiNo || cur.spiNo).trim(),
    payload.issueDate ? new Date(payload.issueDate) : cur.issueDate,
    payload.expDate !== undefined
      ? payload.expDate
        ? new Date(payload.expDate)
        : null
      : cur.expDate,
    String(payload.worksiteType ?? cur.worksiteType ?? "In House").trim(),
    String(payload.processName ?? cur.processName ?? "Stitching").trim(),
    String(payload.issueMode ?? cur.issueMode ?? "Manual").trim(),
    lotNo,
    productSku,
    payload.partyId !== undefined
      ? payload.partyId
        ? String(payload.partyId)
        : null
      : cur.partyId,
    payload.partyName !== undefined
      ? payload.partyName
        ? String(payload.partyName).trim()
        : null
      : cur.partyName,
    payload.partyMobile !== undefined
      ? payload.partyMobile
        ? String(payload.partyMobile).trim()
        : null
      : cur.partyMobile,
    payload.partyAddress !== undefined
      ? payload.partyAddress
        ? String(payload.partyAddress).trim()
        : null
      : cur.partyAddress,
    payload.partyGstin !== undefined
      ? payload.partyGstin
        ? String(payload.partyGstin).trim()
        : null
      : cur.partyGstin,
    JSON.stringify(lots),
    JSON.stringify(bundles),
    JSON.stringify(materials),
    bundleCount,
    qty,
    String(payload.remarks ?? cur.remarks ?? "").trim(),
    String(payload.preparedBy ?? cur.preparedBy ?? "").trim(),
    String(payload.issueBy ?? cur.issueBy ?? "").trim(),
    String(payload.checkedBy ?? cur.checkedBy ?? "").trim(),
    String(payload.status ?? cur.status ?? "Accepted").trim()
  );

  return rows[0];
}

export async function deleteStitchingIssueRepo(userId, id) {
  await ensureStitchingIssueTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "StitchingIssue" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!rows || rows.length === 0) {
    const err = new Error("Stitching issue not found.");
    err.statusCode = 404;
    throw err;
  }
  return { id: rows[0].id };
}
