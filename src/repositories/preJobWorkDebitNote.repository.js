import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePreJobWorkDebitNoteTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreJobWorkDebitNote" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "dnNo" TEXT NOT NULL,
      "dnDate" TEXT NOT NULL,
      "invoiceType" TEXT NOT NULL DEFAULT 'Tax Invoice',
      "invoiceId" TEXT NOT NULL DEFAULT '',
      "invoiceNo" TEXT NOT NULL DEFAULT '',
      "partyBillNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "partyStateCode" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "totalQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "addLessJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_pre_job_work_dn_user_id"
    ON "PreJobWorkDebitNote" ("userId");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function getFiscalYearLabel() {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    dnNo: row.dnNo,
    dnDate: row.dnDate,
    invoiceType: row.invoiceType || "Tax Invoice",
    invoiceId: row.invoiceId || "",
    invoiceNo: row.invoiceNo || "",
    partyBillNo: row.partyBillNo || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    partyStateCode: row.partyStateCode || "",
    preparedBy: row.preparedBy || "",
    remarks: row.remarks || "",
    totalQty: Number(row.totalQty || 0),
    grossAmount: Number(row.grossAmount || 0),
    addLessAmount: Number(row.addLessAmount || 0),
    roundOff: Number(row.roundOff || 0),
    netAmount: Number(row.netAmount || 0),
    items: parseJsonArray(row.itemsJson),
    addLessItems: parseJsonArray(row.addLessJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function syncInvoiceDebitTotals(userId, invoiceId) {
  if (!invoiceId) return;
  const dnRows = await safeQuery(
    `SELECT COALESCE(SUM("netAmount"), 0) AS "dnSum" FROM "PreJobWorkDebitNote" WHERE "userId" = $1 AND "invoiceId" = $2`,
    [userId, invoiceId]
  );
  const dnSum = Number(dnRows?.[0]?.dnSum || 0);
  await prisma.$executeRawUnsafe(
    `UPDATE "PreJobWorkInvoice"
     SET "debitNoteAmount" = $3,
         "pendingAmount" = GREATEST(0, "netAmount" - $3 - "paidAmount"),
         "paymentStatus" = CASE WHEN GREATEST(0, "netAmount" - $3 - "paidAmount") <= 0 THEN 'Close' ELSE 'Due' END,
         "dnStatus" = CASE WHEN $3 > 0 THEN 'Complete' ELSE 'Pending' END,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $2 AND "userId" = $1`,
    userId,
    invoiceId,
    dnSum
  );
}

export const getPreJobWorkDebitNotesRepo = async (userId) => {
  await ensurePreJobWorkDebitNoteTable();

  const rows = await safeQuery(
    `SELECT * FROM "PreJobWorkDebitNote" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );

  const debitNotes = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const dn of debitNotes) {
    const match = String(dn.dnNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextDnNo = `PJWDN/${fy}/${maxSeq + 1}`;

  const rawInvoices = await safeQuery(
    `SELECT "id", "invoiceNo", "invoiceDate", "invoiceType", "partyBillNo", "partyId", "partyName", "totalQty", "itemsJson"
     FROM "PreJobWorkInvoice"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );
  const invoices = (rawInvoices || []).map((inv) => ({
    id: inv.id,
    invoiceNo: inv.invoiceNo,
    invoiceDate: inv.invoiceDate,
    invoiceType: inv.invoiceType || "Tax Invoice",
    partyBillNo: inv.partyBillNo || "",
    partyId: inv.partyId || "",
    partyName: inv.partyName || "",
    totalQty: Number(inv.totalQty || 0),
    items: parseJsonArray(inv.itemsJson),
  }));

  let parties = [];
  try {
    parties = await prisma.party.findMany({
      where: { userId },
      select: {
        id: true,
        partyName: true,
        phone: true,
        gstin: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
      },
      orderBy: { partyName: "asc" },
    });
  } catch {
    parties = await safeQuery(
      `SELECT id, "partyName", phone, gstin, "addressLine1", "addressLine2", city, state FROM "Party" WHERE "userId" = $1 ORDER BY "partyName" ASC`,
      [userId]
    );
  }

  let preparedBy = "TOPLOT CK";
  try {
    const users = await safeQuery(
      `SELECT "fullName", username, email FROM "User" WHERE id = $1 LIMIT 1`,
      [userId]
    );
    if (users && users[0]) {
      preparedBy =
        users[0].fullName || users[0].username || users[0].email || preparedBy;
    }
  } catch {
    // keep default
  }

  return {
    debitNotes,
    nextDnNo,
    invoices,
    parties,
    preparedBy,
  };
};

export const createPreJobWorkDebitNoteRepo = async (userId, payload) => {
  await ensurePreJobWorkDebitNoteTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "dnNo" FROM "PreJobWorkDebitNote" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.dnNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const dnNo = String(payload.dnNo || "").trim() || `PJWDN/${fy}/${maxSeq + 1}`;
  const dnDate = String(payload.dnDate || "").trim();
  const invoiceType = String(payload.invoiceType || "Tax Invoice").trim();
  const invoiceId = String(payload.invoiceId || "").trim();
  const invoiceNo = String(payload.invoiceNo || "").trim();
  const partyBillNo = String(payload.partyBillNo || "").trim();
  const partyId = String(payload.partyId || "").trim();
  const partyName = String(payload.partyName || "").trim();
  const partyMobile = String(payload.partyMobile || "").trim();
  const partyAddress = String(payload.partyAddress || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const partyStateCode =
    String(payload.partyStateCode || "").trim() ||
    (partyGst.length >= 2 && /^\d{2}/.test(partyGst)
      ? partyGst.slice(0, 2)
      : "");
  const preparedBy = String(payload.preparedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const addLessItems = Array.isArray(payload.addLessItems)
    ? payload.addLessItems
    : [];

  const totalQty = items.reduce((s, i) => s + Number(i.dnQty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.dnAmount || 0), 0);
  const addLessAmount = Number(payload.addLessAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number(
    (grossAmount + addLessAmount + roundOff).toFixed(2)
  );

  await prisma.$executeRawUnsafe(
    `INSERT INTO "PreJobWorkDebitNote" (
      "id", "userId", "dnNo", "dnDate", "invoiceType", "invoiceId", "invoiceNo", "partyBillNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst", "partyStateCode",
      "preparedBy", "remarks",
      "totalQty", "grossAmount", "addLessAmount", "roundOff", "netAmount",
      "itemsJson", "addLessJson"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, $12, $13, $14,
      $15, $16,
      $17, $18, $19, $20, $21,
      $22, $23
    )`,
    id,
    userId,
    dnNo,
    dnDate,
    invoiceType,
    invoiceId,
    invoiceNo,
    partyBillNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGst,
    partyStateCode,
    preparedBy,
    remarks,
    totalQty,
    grossAmount,
    addLessAmount,
    roundOff,
    netAmount,
    JSON.stringify(items),
    JSON.stringify(addLessItems)
  );

  await syncInvoiceDebitTotals(userId, invoiceId);

  const created = await safeQuery(
    `SELECT * FROM "PreJobWorkDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, dnNo };
};

export const updatePreJobWorkDebitNoteRepo = async (userId, id, payload) => {
  await ensurePreJobWorkDebitNoteTable();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const addLessItems = Array.isArray(payload.addLessItems)
    ? payload.addLessItems
    : [];

  const invoiceId = String(payload.invoiceId || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const partyStateCode =
    String(payload.partyStateCode || "").trim() ||
    (partyGst.length >= 2 && /^\d{2}/.test(partyGst)
      ? partyGst.slice(0, 2)
      : "");

  const totalQty = items.reduce((s, i) => s + Number(i.dnQty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.dnAmount || 0), 0);
  const addLessAmount = Number(payload.addLessAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number(
    (grossAmount + addLessAmount + roundOff).toFixed(2)
  );

  await prisma.$executeRawUnsafe(
    `UPDATE "PreJobWorkDebitNote" SET
      "dnDate" = $3,
      "invoiceType" = $4,
      "invoiceId" = $5,
      "invoiceNo" = $6,
      "partyBillNo" = $7,
      "partyId" = $8,
      "partyName" = $9,
      "partyMobile" = $10,
      "partyAddress" = $11,
      "partyGst" = $12,
      "partyStateCode" = $13,
      "preparedBy" = $14,
      "remarks" = $15,
      "totalQty" = $16,
      "grossAmount" = $17,
      "addLessAmount" = $18,
      "roundOff" = $19,
      "netAmount" = $20,
      "itemsJson" = $21,
      "addLessJson" = $22,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.dnDate || "").trim(),
    String(payload.invoiceType || "Tax Invoice").trim(),
    invoiceId,
    String(payload.invoiceNo || "").trim(),
    String(payload.partyBillNo || "").trim(),
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    String(payload.partyAddress || "").trim(),
    partyGst,
    partyStateCode,
    String(payload.preparedBy || "").trim(),
    String(payload.remarks || "").trim(),
    totalQty,
    grossAmount,
    addLessAmount,
    roundOff,
    netAmount,
    JSON.stringify(items),
    JSON.stringify(addLessItems)
  );

  await syncInvoiceDebitTotals(userId, invoiceId);

  const updated = await safeQuery(
    `SELECT * FROM "PreJobWorkDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deletePreJobWorkDebitNoteRepo = async (userId, id) => {
  await ensurePreJobWorkDebitNoteTable();
  const existing = await safeQuery(
    `SELECT "invoiceId" FROM "PreJobWorkDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  await prisma.$executeRawUnsafe(
    `DELETE FROM "PreJobWorkDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (existing && existing[0]?.invoiceId) {
    await syncInvoiceDebitTotals(userId, existing[0].invoiceId);
  }
  return { id, deleted: true };
};
