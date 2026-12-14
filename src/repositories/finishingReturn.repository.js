import crypto from "node:crypto";
import prisma from "../config/prisma.js";
import { ensureFinishingPcsIssueTable } from "./finishingPcsIssue.repository.js";

let tableReady = false;

async function ensureTable() {
  if (tableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "FinishingReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "fprNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "issueId" TEXT,
      "issueNo" TEXT NOT NULL DEFAULT '',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "processName" TEXT NOT NULL DEFAULT '',
      "processRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "sourceType" TEXT NOT NULL DEFAULT 'Manual',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stockInQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pcsDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "issueBy" TEXT NOT NULL DEFAULT '',
      "expectedRequiredDate" TIMESTAMP(3),
      "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FinishingReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FinishingReturn_userId_idx" ON "FinishingReturn" ("userId")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FinishingReturn_issueId_idx" ON "FinishingReturn" ("issueId")`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "checkedBy" TEXT NOT NULL DEFAULT ''`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "processRate" DOUBLE PRECISION NOT NULL DEFAULT 0`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "issueBy" TEXT NOT NULL DEFAULT ''`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "expectedRequiredDate" TIMESTAMP(3)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "partyChallanNo" TEXT NOT NULL DEFAULT ''`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "additionalExpense" DOUBLE PRECISION NOT NULL DEFAULT 0`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "additionalExpenses" JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingReturn" ADD COLUMN IF NOT EXISTS "repairingBy" TEXT NOT NULL DEFAULT ''`);
  tableReady = true;
}

const COLUMNS = `"id", "userId", "fprNo", "returnDate", "issueId", "issueNo", "worksiteType", "processName", "processRate", "sourceType", "lotNo", "productSku", "partyId", "partyName", "partyChallanNo", "returnQty", "shortQty", "stockInQty", "additionalExpense", "additionalExpenses", "pcsDetails", "remarks", "preparedBy", "checkedBy", "issueBy", "repairingBy", "expectedRequiredDate", "status", "createdAt", "updatedAt"`;
const parseDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
const cleanText = (value) => String(value ?? "").trim();
const safeNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
};

async function nextFprNo(userId) {
  const now = new Date();
  const year = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? year : year - 1;
  const prefix = `FPR/${startYear}-${startYear + 1}/`;
  const rows = await prisma.$queryRawUnsafe(`SELECT "fprNo" FROM "FinishingReturn" WHERE "userId"=$1 AND "fprNo" LIKE $2`, userId, `${prefix}%`);
  const sequence = (rows || []).reduce((max, row) => Math.max(max, Number(String(row.fprNo).slice(prefix.length)) || 0), 0);
  return `${prefix}${sequence + 1}`;
}

async function getMasterOptions(userId) {
  const [partyRows, userRows] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT "id", "partyName", COALESCE("phone", '') AS "mobile", CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address" FROM "Party" WHERE "userId"=$1 AND "isActive"=true ORDER BY "partyName"`, userId).catch(() => []),
    prisma.$queryRawUnsafe(`SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id"=$1 OR "ownerId"=$1 ORDER BY "fullName"`, userId).catch(() => []),
  ]);
  const current = userRows.find((row) => row.id === userId);
  return {
    parties: partyRows || [],
    users: (userRows || []).map((row) => ({ id: row.id, name: cleanText(row.fullName || row.username || row.email) })).filter((row) => row.name),
    preparedBy: cleanText(current?.fullName || current?.username || current?.email),
  };
}

function toIssueSource(row, returns) {
  const usedByDetail = new Map();
  for (const record of returns) {
    if (record.issueId !== row.id) continue;
    for (const detail of record.pcsDetails || []) {
      const key = String(detail.sourceDetailId ?? "");
      const used = usedByDetail.get(key) || { returnQty: 0, shortQty: 0 };
      used.returnQty += safeNumber(detail.returnQty);
      used.shortQty += safeNumber(detail.shortQty);
      usedByDetail.set(key, used);
    }
  }
  const pcsDetails = (Array.isArray(row.pcsDetails) ? row.pcsDetails : []).map((detail, index) => {
    const issuedQty = safeNumber(detail.issueQty);
    const used = usedByDetail.get(String(index)) || { returnQty: 0, shortQty: 0 };
    const returnedQty = used.returnQty + used.shortQty;
    return {
      sourceDetailId: String(index),
      size: cleanText(detail.size) || "-",
      issuedQty,
      pastQty: used.returnQty,
      pastShortQty: used.shortQty,
      returnedQty,
      pendingQty: Math.max(0, issuedQty - returnedQty),
    };
  });
  return { ...row, pcsDetails };
}

export async function getFinishingReturnsRepo(userId) {
  await Promise.all([ensureTable(), ensureFinishingPcsIssueTable()]);
  const [records, issues, masters, prepared] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT ${COLUMNS} FROM "FinishingReturn" WHERE "userId"=$1 ORDER BY "createdAt" DESC`, userId),
    prisma.$queryRawUnsafe(`SELECT "id", "fpiNo", "issueDate", "worksiteType", "processName", "sourceType", "lotNo", "productSku", "partyId", "partyName", "pcsDetails", "qty", "preparedBy", "status" FROM "FinishingPcsIssue" WHERE "userId"=$1 ORDER BY "createdAt" DESC`, userId),
    getMasterOptions(userId),
    nextFprNo(userId),
  ]);
  const returnRows = Array.isArray(records) ? records : [];
  const sources = (Array.isArray(issues) ? issues : []).map((issue) => toIssueSource(issue, returnRows));
  return {
    returns: returnRows,
    sources,
    nextFprNo: prepared,
    parties: masters.parties,
    users: masters.users,
    preparedBy: masters.preparedBy,
  };
}

async function buildRecord(userId, payload, currentId = null) {
  const issueId = cleanText(payload.issueId) || null;
  const pcsDetails = Array.isArray(payload.pcsDetails) ? payload.pcsDetails.map((detail) => {
    const returnQtyVal = safeNumber(detail.returnQty);
    const stockIn = detail.stockIn === undefined ? true : Boolean(detail.stockIn);
    const stockInQtyVal = stockIn
      ? (detail.stockInQty === undefined || detail.stockInQty === null ? returnQtyVal : safeNumber(detail.stockInQty))
      : 0;
    return {
      sourceDetailId: cleanText(detail.sourceDetailId),
      size: cleanText(detail.size) || "-",
      issuedQty: safeNumber(detail.issuedQty),
      pastQty: safeNumber(detail.pastQty),
      pastShortQty: safeNumber(detail.pastShortQty),
      returnQty: returnQtyVal,
      shortQty: safeNumber(detail.shortQty),
      stockIn,
      stockInQty: stockInQtyVal,
      remarks: cleanText(detail.remarks),
      shortDetail: cleanText(detail.shortDetail),
    };
  }) : [];

  if (!pcsDetails.length) {
    const error = new Error("Add at least one piece detail before saving.");
    error.statusCode = 400;
    throw error;
  }
  const returnQty = pcsDetails.reduce((total, detail) => total + detail.returnQty, 0);
  const shortQty = pcsDetails.reduce((total, detail) => total + detail.shortQty, 0);
  const stockInQty = pcsDetails.reduce((total, detail) => total + (detail.stockIn ? detail.stockInQty : 0), 0);
  if (pcsDetails.some((detail) => detail.returnQty + detail.shortQty > detail.issuedQty + 0.00001) && issueId) {
    const error = new Error("Return and short quantities cannot exceed the issued quantity.");
    error.statusCode = 400;
    throw error;
  }
  if (returnQty + shortQty <= 0) {
    const error = new Error("Enter a return quantity or short quantity.");
    error.statusCode = 400;
    throw error;
  }

  let issue = null;
  if (issueId) {
    const issueRows = await prisma.$queryRawUnsafe(`SELECT "id", "userId", "fpiNo", "worksiteType", "processName", "sourceType", "lotNo", "productSku", "partyId", "partyName", "pcsDetails" FROM "FinishingPcsIssue" WHERE "id"=$1 AND "userId"=$2 LIMIT 1`, issueId, userId);
    issue = issueRows?.[0];
    if (!issue) {
      const error = new Error("Selected finishing issue was not found.");
      error.statusCode = 404;
      throw error;
    }
    const priorRows = await prisma.$queryRawUnsafe(`SELECT "id", "pcsDetails" FROM "FinishingReturn" WHERE "userId"=$1 AND "issueId"=$2 AND ($3::text IS NULL OR "id"<>$3)`, userId, issueId, currentId);
    const alreadyUsed = new Map();
    for (const record of priorRows || []) for (const detail of record.pcsDetails || []) {
      const key = String(detail.sourceDetailId ?? "");
      alreadyUsed.set(key, (alreadyUsed.get(key) || 0) + safeNumber(detail.returnQty) + safeNumber(detail.shortQty));
    }
    const sourceDetails = Array.isArray(issue.pcsDetails) ? issue.pcsDetails : [];
    for (const detail of pcsDetails) {
      const sourceIndex = Number(detail.sourceDetailId);
      if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= sourceDetails.length) {
        const error = new Error("A selected issue size is no longer available.");
        error.statusCode = 400;
        throw error;
      }
      const issuedQty = safeNumber(sourceDetails[sourceIndex].issueQty);
      const available = Math.max(0, issuedQty - (alreadyUsed.get(String(sourceIndex)) || 0));
      if (detail.returnQty + detail.shortQty > available + 0.00001) {
        const error = new Error(`Return and short quantities exceed the pending ${detail.size} quantity (${available}).`);
        error.statusCode = 400;
        throw error;
      }
      detail.issuedQty = issuedQty;
    }
  }

  const additionalExpenses = Array.isArray(payload.additionalExpenses)
    ? payload.additionalExpenses.map((entry) => ({
        id: cleanText(entry.id) || crypto.randomUUID(),
        particular: cleanText(entry.particular),
        serviceProviderId: cleanText(entry.serviceProviderId) || null,
        serviceProviderName: cleanText(entry.serviceProviderName),
        lrNo: cleanText(entry.lrNo),
        amount: safeNumber(entry.amount),
      }))
    : [];
  const additionalExpense = additionalExpenses.length
    ? additionalExpenses.reduce((sum, entry) => sum + entry.amount, 0)
    : safeNumber(payload.additionalExpense);

  return {
    issue,
    pcsDetails,
    returnQty,
    shortQty,
    stockInQty,
    additionalExpense,
    additionalExpenses,
    issueId,
    issueNo: issue?.fpiNo || cleanText(payload.issueNo),
    worksiteType: cleanText(payload.worksiteType || issue?.worksiteType) || "In House",
    processName: cleanText(payload.processName || issue?.processName),
    processRate: safeNumber(payload.processRate),
    sourceType: cleanText(payload.sourceType) || "Manual",
    lotNo: cleanText(payload.lotNo || issue?.lotNo),
    productSku: cleanText(payload.productSku || issue?.productSku),
    partyId: cleanText(payload.partyId || issue?.partyId) || null,
    partyName: cleanText(payload.partyName || issue?.partyName),
    partyChallanNo: cleanText(payload.partyChallanNo),
    returnDate: parseDate(payload.returnDate) || new Date(),
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy),
    checkedBy: cleanText(payload.checkedBy),
    issueBy: cleanText(payload.issueBy),
    repairingBy: cleanText(payload.repairingBy),
    expectedRequiredDate: parseDate(payload.expectedRequiredDate),
    status: cleanText(payload.status) || "Open",
  };
}

export async function createFinishingReturnRepo(userId, payload = {}) {
  await Promise.all([ensureTable(), ensureFinishingPcsIssueTable()]);
  const data = await buildRecord(userId, payload);
  const id = crypto.randomUUID();
  const fprNo = cleanText(payload.fprNo) || await nextFprNo(userId);
  const inserted = await prisma.$queryRawUnsafe(`INSERT INTO "FinishingReturn" ("id", "userId", "fprNo", "returnDate", "issueId", "issueNo", "worksiteType", "processName", "processRate", "sourceType", "lotNo", "productSku", "partyId", "partyName", "partyChallanNo", "returnQty", "shortQty", "stockInQty", "additionalExpense", "additionalExpenses", "pcsDetails", "remarks", "preparedBy", "checkedBy", "issueBy", "repairingBy", "expectedRequiredDate", "status", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22,$23,$24,$25,$26,$27,$28,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING ${COLUMNS}`,
    id, userId, fprNo, data.returnDate, data.issueId, data.issueNo, data.worksiteType, data.processName, data.processRate, data.sourceType, data.lotNo, data.productSku, data.partyId, data.partyName, data.partyChallanNo, data.returnQty, data.shortQty, data.stockInQty, data.additionalExpense, JSON.stringify(data.additionalExpenses), JSON.stringify(data.pcsDetails), data.remarks, data.preparedBy, data.checkedBy, data.issueBy, data.repairingBy, data.expectedRequiredDate, data.status);
  return inserted[0];
}

export async function updateFinishingReturnRepo(userId, id, payload = {}) {
  await Promise.all([ensureTable(), ensureFinishingPcsIssueTable()]);
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "FinishingReturn" WHERE "id"=$1 AND "userId"=$2 LIMIT 1`,
    id,
    userId,
  );
  if (!existingRows?.length) {
    const error = new Error("Finishing Return not found.");
    error.statusCode = 404;
    throw error;
  }

  const data = await buildRecord(userId, payload, id);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "FinishingReturn" SET "returnDate"=$3, "issueId"=$4, "issueNo"=$5, "worksiteType"=$6, "processName"=$7, "processRate"=$8, "sourceType"=$9, "lotNo"=$10, "productSku"=$11, "partyId"=$12, "partyName"=$13, "partyChallanNo"=$14, "returnQty"=$15, "shortQty"=$16, "stockInQty"=$17, "additionalExpense"=$18, "additionalExpenses"=$19::jsonb, "pcsDetails"=$20::jsonb, "remarks"=$21, "preparedBy"=$22, "checkedBy"=$23, "issueBy"=$24, "repairingBy"=$25, "expectedRequiredDate"=$26, "status"=$27, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "userId"=$2 RETURNING ${COLUMNS}`,
    id, userId, data.returnDate, data.issueId, data.issueNo, data.worksiteType,
    data.processName, data.processRate, data.sourceType, data.lotNo, data.productSku,
    data.partyId, data.partyName, data.partyChallanNo, data.returnQty, data.shortQty, data.stockInQty,
    data.additionalExpense, JSON.stringify(data.additionalExpenses), JSON.stringify(data.pcsDetails), data.remarks, data.preparedBy, data.checkedBy,
    data.issueBy, data.repairingBy, data.expectedRequiredDate, data.status,
  );
  return updated[0];
}

export async function deleteFinishingReturnRepo(userId, id) {
  await ensureTable();
  const deleted = await prisma.$queryRawUnsafe(`DELETE FROM "FinishingReturn" WHERE "id"=$1 AND "userId"=$2 RETURNING "id"`, id, userId);
  if (!deleted?.length) {
    const error = new Error("Finishing Return not found.");
    error.statusCode = 404;
    throw error;
  }
  return { id };
}
