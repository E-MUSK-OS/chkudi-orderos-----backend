import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureMillProcessReturnTable } from "./millProcessReturn.repository.js";

let tableEnsured = false;

export async function ensureMillProcessInvoiceTable() {
  if (tableEnsured) return;
  await ensureMillProcessReturnTable();
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MillProcessInvoice" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "invoiceNo" TEXT NOT NULL,
      "invoiceDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "invoiceType" TEXT NOT NULL DEFAULT 'Tax Invoice',
      "partyBillNo" TEXT NOT NULL DEFAULT '',
      "dueDays" INTEGER NOT NULL DEFAULT 0,
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "returnId" TEXT,
      "mprNo" TEXT NOT NULL DEFAULT '',
      "partyChallanNos" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOffValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "debitNoteAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paymentStatus" TEXT NOT NULL DEFAULT 'In-Grace',
      "dnStatus" TEXT NOT NULL DEFAULT 'Pending',
      "brokerName" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "taxBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MillProcessInvoice_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "MillProcessInvoice" ADD COLUMN IF NOT EXISTS "taxBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "MillProcessInvoice_userId_idx" ON "MillProcessInvoice" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "invoiceNo", "invoiceDate", "invoiceType", "partyBillNo", "dueDays",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
  "returnId", "mprNo", "partyChallanNos",
  "items", "qty", "grossAmount", "addLessAmount", "roundOff", "roundOffValue", "netAmount",
  "debitNoteAmount", "paidAmount", "pendingAmount",
  "paymentStatus", "dnStatus", "brokerName", "remarks", "preparedBy", "taxBreakdown",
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
const safeSignedNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function computeNextInvoiceNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `MPI/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "invoiceNo" FROM "MillProcessInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.invoiceNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getMillProcessInvoicesRepo(userId) {
  await ensureMillProcessInvoiceTable();
  const [records, parties, returns, users, nextInvoiceNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "MillProcessInvoice" WHERE "userId" = $1 ORDER BY "invoiceDate" DESC, "createdAt" DESC`,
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
      `SELECT "id", "mprNo", "returnDate", "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
              "partyChallanNo", "returnQty", "items"
       FROM "MillProcessReturn"
       WHERE "userId" = $1
       ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    ),
    computeNextInvoiceNo(userId),
  ]);

  const preparedBy = cleanText(
    users[0]?.fullName || users[0]?.username || users[0]?.email
  );

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      dueDays: Number(r.dueDays || 0),
      qty: Number(r.qty || 0),
      grossAmount: Number(r.grossAmount || 0),
      addLessAmount: Number(r.addLessAmount || 0),
      roundOff: Number(r.roundOff || 0),
      roundOffValue: Number(r.roundOffValue || 0),
      netAmount: Number(r.netAmount || 0),
      debitNoteAmount: Number(r.debitNoteAmount || 0),
      paidAmount: Number(r.paidAmount || 0),
      pendingAmount: Number(r.pendingAmount || 0),
    })),
    parties,
    returns: (Array.isArray(returns) ? returns : []).map((ret) => ({
      ...ret,
      returnQty: Number(ret.returnQty || 0),
    })),
    preparedBy,
    nextInvoiceNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const qty = safeNumber(it?.qty);
    const processRate = safeNumber(it?.processRate);
    const amt =
      it?.amt !== undefined && it?.amt !== null && it?.amt !== ""
        ? safeNumber(it.amt)
        : Number((qty * processRate).toFixed(2));
    return {
      id: cleanText(it?.id) || `mpi-item-${idx}-${Date.now()}`,
      returnId: cleanText(it?.returnId) || null,
      mprNo: cleanText(it?.mprNo),
      designMaterial: cleanText(it?.designMaterial),
      materialName: cleanText(it?.materialName),
      processName: cleanText(it?.processName) || "Mill Process",
      hsnCode: cleanText(it?.hsnCode),
      partyChallanNo: cleanText(it?.partyChallanNo),
      qty,
      processRate,
      amt,
      unit: cleanText(it?.unit) || "Mtr",
    };
  });

  const qty = Number(items.reduce((s, it) => s + it.qty, 0).toFixed(2));
  const grossAmount = Number(items.reduce((s, it) => s + it.amt, 0).toFixed(2));
  const addLessAmount = safeSignedNumber(payload.addLessAmount);
  const roundOff = safeSignedNumber(payload.roundOff);
  const preRound = grossAmount + addLessAmount + roundOff;
  const netAmount = Number(Math.max(0, Math.round(preRound)).toFixed(2));
  const roundOffValue = Number((netAmount - (grossAmount + addLessAmount)).toFixed(2));

  const debitNoteAmount = safeNumber(payload.debitNoteAmount);
  const paidAmount = safeNumber(payload.paidAmount);
  const pendingAmount = Number(
    Math.max(0, netAmount - debitNoteAmount - paidAmount).toFixed(2)
  );
  const paymentStatus =
    cleanText(payload.paymentStatus) ||
    (pendingAmount <= 0 && netAmount > 0
      ? "Paid"
      : paidAmount > 0
      ? "Partial"
      : "In-Grace");

  const partyChallanNos =
    cleanText(payload.partyChallanNos) ||
    Array.from(new Set(items.map((it) => it.partyChallanNo).filter(Boolean))).join(",");
  const mprNo =
    cleanText(payload.mprNo) ||
    Array.from(new Set(items.map((it) => it.mprNo).filter(Boolean))).join(",");

  return {
    invoiceDate: parseDate(payload.invoiceDate) || new Date(),
    invoiceType: cleanText(payload.invoiceType) || "Tax Invoice",
    partyBillNo: cleanText(payload.partyBillNo),
    dueDays: Math.max(0, parseInt(payload.dueDays ?? 0, 10) || 0),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    partyGst: cleanText(payload.partyGst),
    returnId: cleanText(payload.returnId) || items.find((i) => i.returnId)?.returnId || null,
    mprNo,
    partyChallanNos,
    items,
    qty,
    grossAmount,
    addLessAmount,
    roundOff,
    roundOffValue,
    netAmount,
    debitNoteAmount,
    paidAmount,
    pendingAmount,
    paymentStatus,
    dnStatus: cleanText(payload.dnStatus) || (debitNoteAmount > 0 ? "Created" : "Pending"),
    brokerName: cleanText(payload.brokerName),
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
    taxBreakdown:
      payload.taxBreakdown && typeof payload.taxBreakdown === "object"
        ? payload.taxBreakdown
        : {},
  };
}

export async function createMillProcessInvoiceRepo(userId, payload = {}) {
  await ensureMillProcessInvoiceTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length) {
    const err = new Error("Add at least one invoice item before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const invoiceNo = cleanText(payload.invoiceNo) || (await computeNextInvoiceNo(userId));

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "MillProcessInvoice" (
      "id", "userId", "invoiceNo", "invoiceDate", "invoiceType", "partyBillNo", "dueDays",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "returnId", "mprNo", "partyChallanNos",
      "items", "qty", "grossAmount", "addLessAmount", "roundOff", "roundOffValue", "netAmount",
      "debitNoteAmount", "paidAmount", "pendingAmount",
      "paymentStatus", "dnStatus", "brokerName", "remarks", "preparedBy", "taxBreakdown",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9,$10,$11,$12,
      $13,$14,$15,
      $16::jsonb,$17,$18,$19,$20,$21,$22,
      $23,$24,$25,
      $26,$27,$28,$29,$30,$31::jsonb,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    invoiceNo,
    data.invoiceDate,
    data.invoiceType,
    data.partyBillNo,
    data.dueDays,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.returnId,
    data.mprNo,
    data.partyChallanNos,
    JSON.stringify(data.items),
    data.qty,
    data.grossAmount,
    data.addLessAmount,
    data.roundOff,
    data.roundOffValue,
    data.netAmount,
    data.debitNoteAmount,
    data.paidAmount,
    data.pendingAmount,
    data.paymentStatus,
    data.dnStatus,
    data.brokerName,
    data.remarks,
    data.preparedBy,
    JSON.stringify(data.taxBreakdown || {})
  );

  // Mark linked MillProcessReturn as Invoiced / Complete
  const linkedMprs = data.mprNo
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const mpr of linkedMprs) {
    await prisma
      .$executeRawUnsafe(
        `UPDATE "MillProcessReturn" SET "status" = 'Complete', "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = $1 AND "mprNo" = $2`,
        userId,
        mpr
      )
      .catch(() => {});
  }

  return inserted[0];
}

export async function updateMillProcessInvoiceRepo(userId, id, payload = {}) {
  await ensureMillProcessInvoiceTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "MillProcessInvoice" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Invoice not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "MillProcessInvoice"
     SET "invoiceDate"=$3, "invoiceType"=$4, "partyBillNo"=$5, "dueDays"=$6,
         "partyId"=$7, "partyName"=$8, "partyMobile"=$9, "partyAddress"=$10, "partyGst"=$11,
         "returnId"=$12, "mprNo"=$13, "partyChallanNos"=$14,
         "items"=$15::jsonb, "qty"=$16, "grossAmount"=$17, "addLessAmount"=$18, "roundOff"=$19, "roundOffValue"=$20, "netAmount"=$21,
         "debitNoteAmount"=$22, "paidAmount"=$23, "pendingAmount"=$24,
         "paymentStatus"=$25, "dnStatus"=$26, "brokerName"=$27, "remarks"=$28, "preparedBy"=$29, "taxBreakdown"=$30::jsonb,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.invoiceDate,
    data.invoiceType,
    data.partyBillNo,
    data.dueDays,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.returnId,
    data.mprNo,
    data.partyChallanNos,
    JSON.stringify(data.items),
    data.qty,
    data.grossAmount,
    data.addLessAmount,
    data.roundOff,
    data.roundOffValue,
    data.netAmount,
    data.debitNoteAmount,
    data.paidAmount,
    data.pendingAmount,
    data.paymentStatus,
    data.dnStatus,
    data.brokerName,
    data.remarks,
    data.preparedBy,
    JSON.stringify(data.taxBreakdown || {})
  );
  return updated[0];
}

export async function deleteMillProcessInvoiceRepo(userId, id) {
  await ensureMillProcessInvoiceTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "MillProcessInvoice" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Mill Process Invoice not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
