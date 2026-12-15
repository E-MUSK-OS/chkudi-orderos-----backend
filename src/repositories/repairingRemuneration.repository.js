import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureRepairingReturnTable } from "./repairingReturn.repository.js";

let tableEnsured = false;

export async function ensureRepairingRemunerationTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "RepairingRemuneration" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "remunerationNo" TEXT NOT NULL,
      "remunerationDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "periodFrom" TIMESTAMP(3) NOT NULL,
      "periodTo" TIMESTAMP(3) NOT NULL,
      "entries" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalPenalty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RepairingRemuneration_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "RepairingRemuneration_userId_idx" ON "RepairingRemuneration" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "remunerationNo", "remunerationDate",
  "periodFrom", "periodTo", "entries",
  "totalReturnQty", "totalPenalty", "totalAmount",
  "preparedBy", "createdAt", "updatedAt"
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
const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function computeNextNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `RR/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "remunerationNo" FROM "RepairingRemuneration" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.remunerationNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getRepairingRemunerationsRepo(userId) {
  await ensureRepairingRemunerationTable();
  const [records, users] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "RepairingRemuneration" WHERE "userId" = $1 ORDER BY "remunerationDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    ),
  ]);

  const preparedBy = cleanText(
    users[0]?.fullName || users[0]?.username || users[0]?.email
  );

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      totalReturnQty: Number(r.totalReturnQty || 0),
      totalPenalty: Number(r.totalPenalty || 0),
      totalAmount: Number(r.totalAmount || 0),
    })),
    preparedBy,
  };
}

export async function createRepairingRemunerationRepo(userId, payload = {}) {
  await ensureRepairingRemunerationTable();
  await ensureRepairingReturnTable().catch(() => {});

  const periodFrom = parseDate(payload.periodFrom);
  const periodTo = parseDate(payload.periodTo);
  if (!periodFrom || !periodTo) {
    const err = new Error("Select both Period From and Period To dates.");
    err.statusCode = 400;
    throw err;
  }
  const fromStart = new Date(periodFrom);
  fromStart.setHours(0, 0, 0, 0);
  const toEnd = new Date(periodTo);
  toEnd.setHours(23, 59, 59, 999);

  if (fromStart > toEnd) {
    const err = new Error("Period From cannot be after Period To.");
    err.statusCode = 400;
    throw err;
  }

  const returns = await safeQuery(
    `SELECT "partyId", "partyName", "totalReturnQty", "totalShortQty", "totalPenalty"
     FROM "RepairingReturn"
     WHERE "userId" = $1 AND "returnDate" >= $2 AND "returnDate" <= $3`,
    userId,
    fromStart,
    toEnd
  );

  const byParty = new Map();
  for (const r of returns) {
    const key = cleanText(r.partyName) || "Unknown";
    const cur = byParty.get(key) || {
      partyId: r.partyId || null,
      partyName: key,
      returnQty: 0,
      shortQty: 0,
      penaltyAmount: 0,
      amount: 0,
    };
    cur.returnQty += Number(r.totalReturnQty || 0);
    cur.shortQty += Number(r.totalShortQty || 0);
    cur.penaltyAmount += Number(r.totalPenalty || 0);
    byParty.set(key, cur);
  }

  const entries = Array.from(byParty.values()).map((e) => ({
    ...e,
    returnQty: Number(e.returnQty.toFixed(2)),
    shortQty: Number(e.shortQty.toFixed(2)),
    penaltyAmount: Number(e.penaltyAmount.toFixed(2)),
    amount: Number(Math.max(0, e.penaltyAmount).toFixed(2)),
  }));

  const totalReturnQty = Number(entries.reduce((s, e) => s + e.returnQty, 0).toFixed(2));
  const totalPenalty = Number(entries.reduce((s, e) => s + e.penaltyAmount, 0).toFixed(2));
  const totalAmount = Number(entries.reduce((s, e) => s + e.amount, 0).toFixed(2));

  const id = crypto.randomUUID();
  const remunerationNo = await computeNextNo(userId);
  const preparedBy = cleanText(payload.preparedBy);

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "RepairingRemuneration" (
      "id", "userId", "remunerationNo", "remunerationDate",
      "periodFrom", "periodTo", "entries",
      "totalReturnQty", "totalPenalty", "totalAmount",
      "preparedBy", "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,CURRENT_TIMESTAMP,
      $4,$5,$6::jsonb,
      $7,$8,$9,
      $10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    remunerationNo,
    fromStart,
    toEnd,
    JSON.stringify(entries),
    totalReturnQty,
    totalPenalty,
    totalAmount,
    preparedBy
  );
  return inserted[0];
}

export async function deleteRepairingRemunerationRepo(userId, id) {
  await ensureRepairingRemunerationTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "RepairingRemuneration" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Repairing Remuneration record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
