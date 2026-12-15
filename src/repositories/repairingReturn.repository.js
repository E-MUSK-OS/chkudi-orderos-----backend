import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureRepairingIssueTable } from "./repairingIssue.repository.js";

let tableEnsured = false;

export async function ensureRepairingReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "RepairingReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "returnNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "issueId" TEXT,
      "issueNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalIssueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalPendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalShortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalPenalty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "remark" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RepairingReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "RepairingReturn_userId_idx" ON "RepairingReturn" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "returnNo", "returnDate", "issueId", "issueNo",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
  "lotNo", "productSku", "items",
  "totalIssueQty", "totalPendingQty", "totalReturnQty", "totalShortQty", "totalPenalty",
  "preparedBy", "checkedBy", "remark", "createdAt", "updatedAt"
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
const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function computeNextReturnNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `RPR/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "returnNo" FROM "RepairingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.returnNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function syncIssueTotals(userId, issueId) {
  if (!issueId) return;
  try {
    const sums = await prisma.$queryRawUnsafe(
      `SELECT COALESCE(SUM("totalReturnQty"), 0) AS "ret", COALESCE(SUM("totalShortQty"), 0) AS "sht"
       FROM "RepairingReturn" WHERE "userId" = $1 AND "issueId" = $2`,
      userId,
      issueId
    );
    const ret = Number(sums[0]?.ret || 0);
    const sht = Number(sums[0]?.sht || 0);
    await prisma.$executeRawUnsafe(
      `UPDATE "RepairingIssue"
       SET "receivedQty" = $3,
           "shortQty" = $4,
           "pendingQty" = GREATEST(0, "issueQty" - $3 - $4),
           "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $2 AND "userId" = $1`,
      userId,
      issueId,
      ret,
      sht
    );
  } catch {
    // Non-blocking sync
  }
}

export async function getRepairingReturnsRepo(userId) {
  await ensureRepairingReturnTable();
  await ensureRepairingIssueTable().catch(() => {});

  const [records, issues, parties, users, nextReturnNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "RepairingReturn" WHERE "userId" = $1 ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "repairingNo", "issueDate", "partyId", "partyName", "productSku", "lotNo",
              "items", "issueQty", "receivedQty", "shortQty", "pendingQty", "remark"
       FROM "RepairingIssue"
       WHERE "userId" = $1
       ORDER BY "issueDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              COALESCE("gstin", '') AS "gst",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC NULLS LAST
       LIMIT 50`,
      userId
    ),
    computeNextReturnNo(userId),
  ]);

  const currentUser = users.find((u) => u.id === userId);
  const preparedBy = cleanText(
    currentUser?.fullName || currentUser?.username || currentUser?.email
  );
  const userOptions = users.map((u) => ({
    id: u.id,
    name: cleanText(u.fullName || u.username || u.email) || "User",
    username: cleanText(u.username),
  }));

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      totalIssueQty: Number(r.totalIssueQty || 0),
      totalPendingQty: Number(r.totalPendingQty || 0),
      totalReturnQty: Number(r.totalReturnQty || 0),
      totalShortQty: Number(r.totalShortQty || 0),
      totalPenalty: Number(r.totalPenalty || 0),
    })),
    issues: issues.map((i) => ({
      ...i,
      issueQty: Number(i.issueQty || 0),
      receivedQty: Number(i.receivedQty || 0),
      shortQty: Number(i.shortQty || 0),
      pendingQty: Number(i.pendingQty || 0),
    })),
    parties,
    users: userOptions,
    preparedBy,
    nextReturnNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const issueQty = safeNumber(it?.issueQty);
    const receivedQty = safeNumber(it?.receivedQty);
    const shortQty = safeNumber(it?.shortQty);
    const pendingQty = Number(Math.max(0, issueQty - receivedQty - shortQty).toFixed(2));
    return {
      id: cleanText(it?.id) || `rpr-item-${idx}-${Date.now()}`,
      bundleNo: cleanText(it?.bundleNo),
      issueQty,
      issuedRemark: cleanText(it?.issuedRemark),
      pendingQty,
      receivedQty,
      shortQty,
      returnRemark: cleanText(it?.returnRemark),
      penaltyAmount: safeNumber(it?.penaltyAmount),
      penaltyReason: cleanText(it?.penaltyReason),
    };
  });

  return {
    returnDate: parseDate(payload.returnDate) || new Date(),
    issueId: cleanText(payload.issueId) || null,
    issueNo: cleanText(payload.issueNo),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    partyGst: cleanText(payload.partyGst),
    lotNo: cleanText(payload.lotNo),
    productSku: cleanText(payload.productSku),
    items,
    totalIssueQty: Number(items.reduce((s, i) => s + i.issueQty, 0).toFixed(2)),
    totalPendingQty: Number(items.reduce((s, i) => s + i.pendingQty, 0).toFixed(2)),
    totalReturnQty: Number(items.reduce((s, i) => s + i.receivedQty, 0).toFixed(2)),
    totalShortQty: Number(items.reduce((s, i) => s + i.shortQty, 0).toFixed(2)),
    totalPenalty: Number(items.reduce((s, i) => s + i.penaltyAmount, 0).toFixed(2)),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
    checkedBy: cleanText(payload.checkedBy),
    remark: cleanText(payload.remark),
  };
}

export async function createRepairingReturnRepo(userId, payload = {}) {
  await ensureRepairingReturnTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const returnNo = cleanText(payload.returnNo) || (await computeNextReturnNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "RepairingReturn" (
      "id", "userId", "returnNo", "returnDate", "issueId", "issueNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "lotNo", "productSku", "items",
      "totalIssueQty", "totalPendingQty", "totalReturnQty", "totalShortQty", "totalPenalty",
      "preparedBy", "checkedBy", "remark", "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,$10,$11,
      $12,$13,$14::jsonb,
      $15,$16,$17,$18,$19,
      $20,$21,$22,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    returnNo,
    data.returnDate,
    data.issueId,
    data.issueNo,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.lotNo,
    data.productSku,
    JSON.stringify(data.items),
    data.totalIssueQty,
    data.totalPendingQty,
    data.totalReturnQty,
    data.totalShortQty,
    data.totalPenalty,
    data.preparedBy,
    data.checkedBy,
    data.remark
  );
  await syncIssueTotals(userId, data.issueId);
  return inserted[0];
}

export async function updateRepairingReturnRepo(userId, id, payload = {}) {
  await ensureRepairingReturnTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "RepairingReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Repairing Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "RepairingReturn"
     SET "returnDate"=$3, "issueId"=$4, "issueNo"=$5,
         "partyId"=$6, "partyName"=$7, "partyMobile"=$8, "partyAddress"=$9, "partyGst"=$10,
         "lotNo"=$11, "productSku"=$12, "items"=$13::jsonb,
         "totalIssueQty"=$14, "totalPendingQty"=$15, "totalReturnQty"=$16, "totalShortQty"=$17, "totalPenalty"=$18,
         "preparedBy"=$19, "checkedBy"=$20, "remark"=$21,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.returnDate,
    data.issueId,
    data.issueNo,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.lotNo,
    data.productSku,
    JSON.stringify(data.items),
    data.totalIssueQty,
    data.totalPendingQty,
    data.totalReturnQty,
    data.totalShortQty,
    data.totalPenalty,
    data.preparedBy,
    data.checkedBy,
    data.remark
  );
  await syncIssueTotals(userId, data.issueId);
  if (current.issueId && current.issueId !== data.issueId) {
    await syncIssueTotals(userId, current.issueId);
  }
  return updated[0];
}

export async function deleteRepairingReturnRepo(userId, id) {
  await ensureRepairingReturnTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "RepairingReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id", "issueId"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Repairing Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  await syncIssueTotals(userId, deleted[0].issueId);
  return { deletedId: deleted[0].id };
}
