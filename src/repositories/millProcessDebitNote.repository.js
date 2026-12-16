import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureMillProcessInvoiceTable } from "./millProcessInvoice.repository.js";

let tableEnsured = false;

export async function ensureMillProcessDebitNoteTable() {
  if (tableEnsured) return;
  await ensureMillProcessInvoiceTable();
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MillProcessDebitNote" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "dnNo" TEXT NOT NULL,
      "dnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "invoiceType" TEXT NOT NULL DEFAULT 'Tax Invoice',
      "invoiceId" TEXT,
      "invoiceNo" TEXT NOT NULL DEFAULT '',
      "partyBillNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOffValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MillProcessDebitNote_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "MillProcessDebitNote_userId_idx" ON "MillProcessDebitNote" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "dnNo", "dnDate", "invoiceType", "invoiceId", "invoiceNo", "partyBillNo",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
  "items", "qty", "grossAmount", "addLessAmount", "roundOff", "roundOffValue", "netAmount",
  "taxBreakdown", "remarks", "preparedBy",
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

async function computeNextDnNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `MPDN/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "dnNo" FROM "MillProcessDebitNote" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.dnNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function syncLinkedInvoice(userId, invoiceNos = []) {
  const uniqueInvoices = Array.from(
    new Set(invoiceNos.map((v) => cleanText(v)).filter(Boolean))
  );
  if (!uniqueInvoices.length) return;

  for (const invoiceNo of uniqueInvoices) {
    const invRows = await safeQuery(
      `SELECT "id", "netAmount", "paidAmount" FROM "MillProcessInvoice" WHERE "userId" = $1 AND "invoiceNo" = $2 LIMIT 1`,
      userId,
      invoiceNo
    );
    if (!invRows.length) continue;

    const dnRows = await safeQuery(
      `SELECT COALESCE(SUM("netAmount"), 0) AS "dnTotal" FROM "MillProcessDebitNote" WHERE "userId" = $1 AND "invoiceNo" = $2`,
      userId,
      invoiceNo
    );
    const debitNoteAmount = Number(Number(dnRows[0]?.dnTotal || 0).toFixed(2));
    const netAmount = safeNumber(invRows[0].netAmount);
    const paidAmount = safeNumber(invRows[0].paidAmount);
    const pendingAmount = Number(
      Math.max(0, netAmount - debitNoteAmount - paidAmount).toFixed(2)
    );
    const dnStatus = debitNoteAmount > 0 ? "Created" : "Pending";

    await prisma.$executeRawUnsafe(
      `UPDATE "MillProcessInvoice"
       SET "debitNoteAmount" = $3, "pendingAmount" = $4, "dnStatus" = $5, "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $1 AND "userId" = $2`,
      invRows[0].id,
      userId,
      debitNoteAmount,
      pendingAmount,
      dnStatus
    );
  }
}

export async function getMillProcessDebitNotesRepo(userId) {
  await ensureMillProcessDebitNoteTable();
  const [records, parties, invoices, users, nextDnNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "MillProcessDebitNote" WHERE "userId" = $1 ORDER BY "dnDate" DESC, "createdAt" DESC`,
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
      `SELECT "id", "invoiceNo", "invoiceDate", "invoiceType", "partyBillNo",
              "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
              "qty", "items"
       FROM "MillProcessInvoice"
       WHERE "userId" = $1
       ORDER BY "invoiceDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    ),
    computeNextDnNo(userId),
  ]);

  const preparedBy = cleanText(
    users[0]?.fullName || users[0]?.username || users[0]?.email
  );

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      qty: Number(r.qty || 0),
      grossAmount: Number(r.grossAmount || 0),
      addLessAmount: Number(r.addLessAmount || 0),
      roundOff: Number(r.roundOff || 0),
      roundOffValue: Number(r.roundOffValue || 0),
      netAmount: Number(r.netAmount || 0),
    })),
    parties,
    invoices: (Array.isArray(invoices) ? invoices : []).map((inv) => ({
      ...inv,
      qty: Number(inv.qty || 0),
    })),
    preparedBy,
    nextDnNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const invoiceQty = safeNumber(it?.invoiceQty);
    const invoiceRate = safeNumber(it?.invoiceRate);
    const invoiceAmount =
      it?.invoiceAmount !== undefined && it?.invoiceAmount !== null && it?.invoiceAmount !== ""
        ? safeNumber(it.invoiceAmount)
        : Number((invoiceQty * invoiceRate).toFixed(2));
    const dnQty = safeNumber(it?.dnQty);
    const dnRate = safeNumber(it?.dnRate);
    const dnAmount =
      it?.dnAmount !== undefined && it?.dnAmount !== null && it?.dnAmount !== ""
        ? safeNumber(it.dnAmount)
        : Number((dnQty * dnRate).toFixed(2));
    return {
      id: cleanText(it?.id) || `mpdn-item-${idx}-${Date.now()}`,
      designMaterial: cleanText(it?.designMaterial),
      materialName: cleanText(it?.materialName),
      processName: cleanText(it?.processName) || "Mill Process",
      mprNo: cleanText(it?.mprNo),
      invoiceQty,
      invoiceRate,
      invoiceAmount,
      dnQty,
      dnRate,
      dnAmount,
      unit: cleanText(it?.unit) || "MTR",
    };
  });

  const qty = Number(items.reduce((s, it) => s + it.dnQty, 0).toFixed(2));
  const grossAmount = Number(items.reduce((s, it) => s + it.dnAmount, 0).toFixed(2));
  const addLessAmount = safeSignedNumber(payload.addLessAmount);
  const roundOff = safeSignedNumber(payload.roundOff);
  const preRound = grossAmount + addLessAmount + roundOff;
  const netAmount = Number(Math.max(0, Math.round(preRound)).toFixed(2));
  const roundOffValue = Number((netAmount - (grossAmount + addLessAmount)).toFixed(2));

  return {
    dnDate: parseDate(payload.dnDate) || new Date(),
    invoiceType: cleanText(payload.invoiceType) || "Tax Invoice",
    invoiceId: cleanText(payload.invoiceId) || null,
    invoiceNo: cleanText(payload.invoiceNo),
    partyBillNo: cleanText(payload.partyBillNo),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    partyGst: cleanText(payload.partyGst),
    items,
    qty,
    grossAmount,
    addLessAmount,
    roundOff,
    roundOffValue,
    netAmount,
    taxBreakdown:
      payload.taxBreakdown && typeof payload.taxBreakdown === "object"
        ? payload.taxBreakdown
        : {},
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
  };
}

export async function createMillProcessDebitNoteRepo(userId, payload = {}) {
  await ensureMillProcessDebitNoteTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length) {
    const err = new Error("Add at least one debit note item before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const dnNo = cleanText(payload.dnNo) || (await computeNextDnNo(userId));

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "MillProcessDebitNote" (
      "id", "userId", "dnNo", "dnDate", "invoiceType", "invoiceId", "invoiceNo", "partyBillNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "items", "qty", "grossAmount", "addLessAmount", "roundOff", "roundOffValue", "netAmount",
      "taxBreakdown", "remarks", "preparedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,
      $9,$10,$11,$12,$13,
      $14::jsonb,$15,$16,$17,$18,$19,$20,
      $21::jsonb,$22,$23,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    dnNo,
    data.dnDate,
    data.invoiceType,
    data.invoiceId,
    data.invoiceNo,
    data.partyBillNo,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    JSON.stringify(data.items),
    data.qty,
    data.grossAmount,
    data.addLessAmount,
    data.roundOff,
    data.roundOffValue,
    data.netAmount,
    JSON.stringify(data.taxBreakdown),
    data.remarks,
    data.preparedBy
  );

  await syncLinkedInvoice(userId, [data.invoiceNo]);
  return inserted[0];
}

export async function updateMillProcessDebitNoteRepo(userId, id, payload = {}) {
  await ensureMillProcessDebitNoteTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "MillProcessDebitNote" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Debit Note not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "MillProcessDebitNote"
     SET "dnDate"=$3, "invoiceType"=$4, "invoiceId"=$5, "invoiceNo"=$6, "partyBillNo"=$7,
         "partyId"=$8, "partyName"=$9, "partyMobile"=$10, "partyAddress"=$11, "partyGst"=$12,
         "items"=$13::jsonb, "qty"=$14, "grossAmount"=$15, "addLessAmount"=$16, "roundOff"=$17, "roundOffValue"=$18, "netAmount"=$19,
         "taxBreakdown"=$20::jsonb, "remarks"=$21, "preparedBy"=$22,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.dnDate,
    data.invoiceType,
    data.invoiceId,
    data.invoiceNo,
    data.partyBillNo,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    JSON.stringify(data.items),
    data.qty,
    data.grossAmount,
    data.addLessAmount,
    data.roundOff,
    data.roundOffValue,
    data.netAmount,
    JSON.stringify(data.taxBreakdown),
    data.remarks,
    data.preparedBy
  );

  await syncLinkedInvoice(userId, [current.invoiceNo, data.invoiceNo]);
  return updated[0];
}

export async function deleteMillProcessDebitNoteRepo(userId, id) {
  await ensureMillProcessDebitNoteTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id", "invoiceNo" FROM "MillProcessDebitNote" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Debit Note not found.");
    err.statusCode = 404;
    throw err;
  }

  await prisma.$queryRawUnsafe(
    `DELETE FROM "MillProcessDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );

  await syncLinkedInvoice(userId, [existing[0].invoiceNo]);
  return { deletedId: id };
}
