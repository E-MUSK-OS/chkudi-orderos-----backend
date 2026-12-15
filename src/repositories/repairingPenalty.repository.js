import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureRepairingReturnTable } from "./repairingReturn.repository.js";
import { ensureRepairingIssueTable } from "./repairingIssue.repository.js";

let tableEnsured = false;

export async function ensureRepairingPenaltyTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "RepairingPenalty" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "penaltyNo" TEXT NOT NULL,
      "penaltyDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "returnId" TEXT,
      "returnNo" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "department" TEXT NOT NULL DEFAULT 'Repairing',
      "totalQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmt" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "details" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "RepairingPenalty_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "RepairingPenalty_userId_idx" ON "RepairingPenalty" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "penaltyNo", "penaltyDate", "returnId", "returnNo",
  "partyName", "productSku", "lotNo", "department",
  "totalQty", "totalAmt", "details", "createdAt", "updatedAt"
`;

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function computeNextPenaltyNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `RPP/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "penaltyNo" FROM "RepairingPenalty" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.penaltyNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function syncPenaltiesFromReturns(userId) {
  await ensureRepairingReturnTable().catch(() => {});
  await ensureRepairingIssueTable().catch(() => {});

  const returnsWithPenalty = await safeQuery(
    `SELECT r."id", r."returnNo", r."returnDate", r."partyName", r."productSku", r."lotNo",
            r."items", r."totalPenalty", COALESCE(i."department", 'Repairing') AS "department"
     FROM "RepairingReturn" r
     LEFT JOIN "RepairingIssue" i ON i."id" = r."issueId" AND i."userId" = r."userId"
     WHERE r."userId" = $1 AND COALESCE(r."totalPenalty", 0) > 0`,
    userId
  );

  for (const ret of returnsWithPenalty) {
    const items = Array.isArray(ret.items) ? ret.items : [];
    const penaltyItems = items
      .filter((it) => Number(it?.penaltyAmount || 0) > 0)
      .map((it) => ({
        bundleNo: String(it?.bundleNo || "-"),
        qty: Number(it?.receivedQty || 0) + Number(it?.shortQty || 0),
        penaltyAmount: Number(it?.penaltyAmount || 0),
        penaltyReason: String(it?.penaltyReason || ""),
      }));

    const totalQty = Number(
      penaltyItems.reduce((s, it) => s + Number(it.qty || 0), 0).toFixed(2)
    );
    const totalAmt = Number(ret.totalPenalty || 0);

    const existing = await safeQuery(
      `SELECT "id" FROM "RepairingPenalty" WHERE "userId" = $1 AND "returnId" = $2 LIMIT 1`,
      userId,
      ret.id
    );

    if (existing.length > 0) {
      await prisma.$executeRawUnsafe(
        `UPDATE "RepairingPenalty"
         SET "penaltyDate"=$3, "returnNo"=$4, "partyName"=$5, "productSku"=$6,
             "lotNo"=$7, "department"=$8, "totalQty"=$9, "totalAmt"=$10,
             "details"=$11::jsonb, "updatedAt"=CURRENT_TIMESTAMP
         WHERE "id"=$1 AND "userId"=$2`,
        existing[0].id,
        userId,
        ret.returnDate || new Date(),
        String(ret.returnNo || ""),
        String(ret.partyName || ""),
        String(ret.productSku || ""),
        String(ret.lotNo || ""),
        String(ret.department || "Repairing"),
        totalQty,
        totalAmt,
        JSON.stringify(penaltyItems)
      );
    } else {
      const id = crypto.randomUUID();
      const penaltyNo = await computeNextPenaltyNo(userId);
      await prisma.$executeRawUnsafe(
        `INSERT INTO "RepairingPenalty" (
          "id", "userId", "penaltyNo", "penaltyDate", "returnId", "returnNo",
          "partyName", "productSku", "lotNo", "department",
          "totalQty", "totalAmt", "details", "createdAt", "updatedAt"
        ) VALUES (
          $1,$2,$3,$4,$5,$6,
          $7,$8,$9,$10,
          $11,$12,$13::jsonb,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )`,
        id,
        userId,
        penaltyNo,
        ret.returnDate || new Date(),
        ret.id,
        String(ret.returnNo || ""),
        String(ret.partyName || ""),
        String(ret.productSku || ""),
        String(ret.lotNo || ""),
        String(ret.department || "Repairing"),
        totalQty,
        totalAmt,
        JSON.stringify(penaltyItems)
      );
    }
  }
}

export async function getRepairingPenaltiesRepo(userId) {
  await ensureRepairingPenaltyTable();
  await syncPenaltiesFromReturns(userId);

  const records = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "RepairingPenalty" WHERE "userId" = $1 ORDER BY "penaltyDate" DESC, "createdAt" DESC`,
    userId
  );

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      totalQty: Number(r.totalQty || 0),
      totalAmt: Number(r.totalAmt || 0),
    })),
  };
}

export async function deleteRepairingPenaltyRepo(userId, id) {
  await ensureRepairingPenaltyTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "RepairingPenalty" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Repairing Penalty record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
