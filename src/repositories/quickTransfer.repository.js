import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureQuickTransferTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "QuickTransfer" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "transferNo" TEXT NOT NULL,
      "transferDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "mode" TEXT NOT NULL DEFAULT 'Return + Issue',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "stage" TEXT NOT NULL DEFAULT 'Finishing',
      "processName" TEXT NOT NULL DEFAULT 'Finishing',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "pieces" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "issuedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "QuickTransfer_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "QuickTransfer_userId_idx" ON "QuickTransfer" ("userId")`
  );
  tableEnsured = true;
}

const QT_COLS = `
  "id", "userId", "transferNo", "transferDate", "mode",
  "lotNo", "productSku", "stage", "processName", "worksiteType",
  "partyId", "partyName", "pieces", "items",
  "preparedBy", "issuedBy", "checkedBy", "remarks",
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

const cleanText = (v) => String(v ?? "").trim();
const safeNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

async function computeNextTransferNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `QT/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "transferNo" FROM "QuickTransfer" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.transferNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getQuickTransfersRepo(userId) {
  await ensureQuickTransferTable();

  const [records, lots, parties, users, nextTransferNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${QT_COLS} FROM "QuickTransfer" WHERE "userId" = $1 ORDER BY "transferDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "lotNo", "productSku", "totalQty", "partyName", "status"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC`,
      userId
    ),
    computeNextTransferNo(userId),
  ]);

  const currentUser = users.find((u) => u.id === userId);
  const preparedBy = cleanText(
    currentUser?.fullName || currentUser?.username || currentUser?.email
  );

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      pieces: Number(r.pieces || 0),
    })),
    lots: lots.map((l) => ({
      lotNo: cleanText(l.lotNo),
      productSku: cleanText(l.productSku),
      totalQty: safeNumber(l.totalQty),
      partyName: cleanText(l.partyName),
      status: cleanText(l.status),
    })),
    parties,
    users: users
      .map((u) => ({
        id: u.id,
        name: cleanText(u.fullName || u.username || u.email),
      }))
      .filter((u) => u.name),
    preparedBy,
    nextTransferNo,
  };
}

export async function createQuickTransferRepo(userId, payload = {}) {
  await ensureQuickTransferTable();

  const lotNo = cleanText(payload.lotNo);
  if (!lotNo) {
    const err = new Error("Select a running lot before saving.");
    err.statusCode = 400;
    throw err;
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  const computedPieces = items.reduce((sum, it) => sum + safeNumber(it?.pieces || it?.qty), 0);
  const pieces = safeNumber(payload.pieces) > 0 ? safeNumber(payload.pieces) : computedPieces;

  if (pieces <= 0) {
    const err = new Error("Scan at least one barcode or enter pieces before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const transferNo = cleanText(payload.transferNo) || (await computeNextTransferNo(userId));
  const parsedDate = payload.transferDate ? new Date(payload.transferDate) : new Date();
  const transferDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "QuickTransfer" (
      "id", "userId", "transferNo", "transferDate", "mode",
      "lotNo", "productSku", "stage", "processName", "worksiteType",
      "partyId", "partyName", "pieces", "items",
      "preparedBy", "issuedBy", "checkedBy", "remarks",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,
      $6,$7,$8,$9,$10,
      $11,$12,$13,$14::jsonb,
      $15,$16,$17,$18,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${QT_COLS}`,
    id,
    userId,
    transferNo,
    transferDate,
    cleanText(payload.mode) === "Return Only" ? "Return Only" : "Return + Issue",
    lotNo,
    cleanText(payload.productSku),
    cleanText(payload.stage) || "Finishing",
    cleanText(payload.processName) || "Finishing",
    cleanText(payload.worksiteType) === "Out Side" ? "Out Side" : "In House",
    cleanText(payload.partyId) || null,
    cleanText(payload.partyName),
    pieces,
    JSON.stringify(items),
    cleanText(payload.preparedBy),
    cleanText(payload.issuedBy),
    cleanText(payload.checkedBy),
    cleanText(payload.remarks)
  );

  return inserted[0];
}

export async function deleteQuickTransferRepo(userId, id) {
  await ensureQuickTransferTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "QuickTransfer" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Quick Transfer record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
