import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureRepairingIssueTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "RepairingIssue" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "repairingNo" TEXT NOT NULL,
      "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "sourceType" TEXT NOT NULL DEFAULT 'Stock In',
      "department" TEXT NOT NULL DEFAULT 'Stitching',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "productId" TEXT,
      "productSku" TEXT NOT NULL DEFAULT '',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "sizesSummary" TEXT NOT NULL DEFAULT '',
      "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "expRequiredDate" TIMESTAMP(3),
      "issueBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "remark" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RepairingIssue_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "RepairingIssue_userId_idx" ON "RepairingIssue" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "repairingNo", "issueDate", "sourceType", "department",
  "partyId", "partyName", "productId", "productSku", "lotNo",
  "items", "sizesSummary",
  "issueQty", "receivedQty", "shortQty", "pendingQty",
  "expRequiredDate", "issueBy", "checkedBy", "remark", "status",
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
const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function computeNextRepairingNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `RPI/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "repairingNo" FROM "RepairingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.repairingNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getRepairingIssuesRepo(userId) {
  await ensureRepairingIssueTable();

  const [records, parties, products, users, nextRepairingNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "RepairingIssue" WHERE "userId" = $1 ORDER BY "issueDate" DESC, "createdAt" DESC`,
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
      `SELECT "id", COALESCE("sku", "productName") AS "sku", "productName"
       FROM "Product"
       WHERE "userId" = $1
       ORDER BY "productName" ASC
       LIMIT 300`,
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
    computeNextRepairingNo(userId),
  ]);

  const userOptions = users.map((u) => ({
    id: u.id,
    name: cleanText(u.fullName || u.username || u.email) || "User",
    username: cleanText(u.username),
  }));

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      issueQty: Number(r.issueQty || 0),
      receivedQty: Number(r.receivedQty || 0),
      shortQty: Number(r.shortQty || 0),
      pendingQty: Number(r.pendingQty || 0),
    })),
    parties,
    products,
    users: userOptions,
    nextRepairingNo,
  };
}

function normalizePayload(payload = {}) {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => ({
    id: cleanText(it?.id) || `rpi-item-${idx}-${Date.now()}`,
    size: cleanText(it?.size),
    qty: safeNumber(it?.qty),
    remark: cleanText(it?.remark),
  }));

  const issueQty = Number(items.reduce((s, it) => s + it.qty, 0).toFixed(2));
  const receivedQty = safeNumber(payload.receivedQty);
  const shortQty = safeNumber(payload.shortQty);
  const pendingQty = Number(Math.max(0, issueQty - receivedQty - shortQty).toFixed(2));
  const sizesSummary = Array.from(
    new Set(items.map((it) => it.size).filter(Boolean))
  ).join(",");

  return {
    issueDate: parseDate(payload.issueDate) || new Date(),
    sourceType: cleanText(payload.sourceType) || "Stock In",
    department: cleanText(payload.department) || "Stitching",
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    productId: cleanText(payload.productId) || null,
    productSku: cleanText(payload.productSku),
    lotNo: cleanText(payload.lotNo),
    items,
    sizesSummary,
    issueQty,
    receivedQty,
    shortQty,
    pendingQty,
    expRequiredDate: parseDate(payload.expRequiredDate),
    issueBy: cleanText(payload.issueBy),
    checkedBy: cleanText(payload.checkedBy),
    remark: cleanText(payload.remark),
    status: cleanText(payload.status) || "Open",
  };
}

export async function createRepairingIssueRepo(userId, payload = {}) {
  await ensureRepairingIssueTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length || data.issueQty <= 0) {
    const err = new Error("Add at least one item with Qty > 0.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const repairingNo =
    cleanText(payload.repairingNo) || (await computeNextRepairingNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "RepairingIssue" (
      "id", "userId", "repairingNo", "issueDate", "sourceType", "department",
      "partyId", "partyName", "productId", "productSku", "lotNo",
      "items", "sizesSummary",
      "issueQty", "receivedQty", "shortQty", "pendingQty",
      "expRequiredDate", "issueBy", "checkedBy", "remark", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,$10,$11,
      $12::jsonb,$13,
      $14,$15,$16,$17,
      $18,$19,$20,$21,$22,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    repairingNo,
    data.issueDate,
    data.sourceType,
    data.department,
    data.partyId,
    data.partyName,
    data.productId,
    data.productSku,
    data.lotNo,
    JSON.stringify(data.items),
    data.sizesSummary,
    data.issueQty,
    data.receivedQty,
    data.shortQty,
    data.pendingQty,
    data.expRequiredDate,
    data.issueBy,
    data.checkedBy,
    data.remark,
    data.status
  );
  return inserted[0];
}

export async function updateRepairingIssueRepo(userId, id, payload = {}) {
  await ensureRepairingIssueTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "RepairingIssue" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Repairing Issue record not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload });
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "RepairingIssue"
     SET "issueDate"=$3, "sourceType"=$4, "department"=$5,
         "partyId"=$6, "partyName"=$7, "productId"=$8, "productSku"=$9, "lotNo"=$10,
         "items"=$11::jsonb, "sizesSummary"=$12,
         "issueQty"=$13, "receivedQty"=$14, "shortQty"=$15, "pendingQty"=$16,
         "expRequiredDate"=$17, "issueBy"=$18, "checkedBy"=$19, "remark"=$20, "status"=$21,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.issueDate,
    data.sourceType,
    data.department,
    data.partyId,
    data.partyName,
    data.productId,
    data.productSku,
    data.lotNo,
    JSON.stringify(data.items),
    data.sizesSummary,
    data.issueQty,
    data.receivedQty,
    data.shortQty,
    data.pendingQty,
    data.expRequiredDate,
    data.issueBy,
    data.checkedBy,
    data.remark,
    data.status
  );
  return updated[0];
}

export async function deleteRepairingIssueRepo(userId, id) {
  await ensureRepairingIssueTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "RepairingIssue" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Repairing Issue record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
