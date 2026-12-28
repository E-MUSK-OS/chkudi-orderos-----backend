import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePreFinishingDiscountDebitNoteTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreFinishingDiscountDebitNote" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "ddnNo" TEXT NOT NULL,
      "ddnDate" TEXT NOT NULL,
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
      "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "taxationJson" TEXT NOT NULL DEFAULT '{}',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_pre_finishing_ddn_user_id"
    ON "PreFinishingDiscountDebitNote" ("userId");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "debitNoteAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "pendingAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "dnStatus" TEXT NOT NULL DEFAULT 'Pending'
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

function parseJsonObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function mapRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    ddnNo: row.ddnNo,
    ddnDate: row.ddnDate,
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
    taxAmount: Number(row.taxAmount || 0),
    roundOff: Number(row.roundOff || 0),
    netAmount: Number(row.netAmount || 0),
    items: parseJsonArray(row.itemsJson),
    taxation: parseJsonObject(row.taxationJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function syncInvoiceDebitTotals(userId, invoiceId) {
  if (!invoiceId) return;
  const dnRows = await safeQuery(
    `SELECT COALESCE(SUM("netAmount"), 0) AS "dnSum"
     FROM "PreFinishingDiscountDebitNote"
     WHERE "userId" = $1 AND "invoiceId" = $2`,
    [userId, invoiceId]
  );
  const dnSum = Number(dnRows?.[0]?.dnSum || 0);
  await prisma.$executeRawUnsafe(
    `UPDATE "PreFinishingInvoice"
     SET "debitNoteAmount" = $3,
         "pendingAmount" = GREATEST(0, "netAmount" - $3 - "paidAmount"),
         "paymentStatus" = CASE WHEN GREATEST(0, "netAmount" - $3 - "paidAmount") <= 0 THEN 'Close' ELSE 'Due' END,
         "dnStatus" = CASE WHEN $3 > 0 THEN 'Created' ELSE 'Pending' END,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $2 AND "userId" = $1`,
    userId,
    invoiceId,
    dnSum
  );
}

export const getPreFinishingDiscountDebitNotesRepo = async (userId) => {
  await ensurePreFinishingDiscountDebitNoteTable();

  const rows = await safeQuery(
    `SELECT * FROM "PreFinishingDiscountDebitNote" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );
  const debitNotes = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const dn of debitNotes) {
    const match = String(dn.ddnNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextDdnNo = `PFDDN/${fy}/${maxSeq + 1}`;

  const rawInvoices = await safeQuery(
    `SELECT "id", "pfivNo", "invoiceDate", "invoiceType", "partyBillNo", "partyId", "partyName", "qty", "items"
     FROM "PreFinishingInvoice"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );
  const invoices = (rawInvoices || []).map((inv) => ({
    id: inv.id,
    invoiceNo: inv.pfivNo,
    invoiceDate: inv.invoiceDate,
    invoiceType: inv.invoiceType || "Tax Invoice",
    partyBillNo: inv.partyBillNo || "",
    partyId: inv.partyId || "",
    partyName: inv.partyName || "",
    totalQty: Number(inv.qty || 0),
    items: parseJsonArray(inv.items),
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

  const formattedParties = (parties || []).map((p) => ({
    id: p.id,
    partyName: p.partyName || "",
    mobile: p.phone || p.mobile || "",
    phone: p.phone || p.mobile || "",
    gstin: p.gstin || "",
    address:
      p.address ||
      [p.addressLine1, p.addressLine2, p.city, p.state]
        .filter(Boolean)
        .join(", "),
  }));

  let preparedBy = "OrderOS User";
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
    nextDdnNo,
    invoices,
    parties: formattedParties,
    preparedBy,
  };
};

export const createPreFinishingDiscountDebitNoteRepo = async (
  userId,
  payload
) => {
  await ensurePreFinishingDiscountDebitNoteTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "ddnNo" FROM "PreFinishingDiscountDebitNote" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.ddnNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const ddnNo =
    String(payload.ddnNo || "").trim() || `PFDDN/${fy}/${maxSeq + 1}`;
  const ddnDate = String(payload.ddnDate || "").trim();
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
  const taxation =
    payload.taxation && typeof payload.taxation === "object"
      ? payload.taxation
      : {};

  const totalQty = items.reduce((s, i) => s + Number(i.dnQty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.dnAmount || 0), 0);
  const taxAmount = Number(payload.taxAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number((grossAmount + taxAmount + roundOff).toFixed(2));

  await prisma.$executeRawUnsafe(
    `INSERT INTO "PreFinishingDiscountDebitNote" (
      "id", "userId", "ddnNo", "ddnDate", "invoiceType", "invoiceId", "invoiceNo", "partyBillNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst", "partyStateCode",
      "preparedBy", "remarks",
      "totalQty", "grossAmount", "taxAmount", "roundOff", "netAmount",
      "itemsJson", "taxationJson"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, $12, $13, $14,
      $15, $16,
      $17, $18, $19, $20, $21,
      $22, $23
    )`,
    id,
    userId,
    ddnNo,
    ddnDate,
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
    taxAmount,
    roundOff,
    netAmount,
    JSON.stringify(items),
    JSON.stringify(taxation)
  );

  await syncInvoiceDebitTotals(userId, invoiceId);

  const created = await safeQuery(
    `SELECT * FROM "PreFinishingDiscountDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, ddnNo };
};

export const updatePreFinishingDiscountDebitNoteRepo = async (
  userId,
  id,
  payload
) => {
  await ensurePreFinishingDiscountDebitNoteTable();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const taxation =
    payload.taxation && typeof payload.taxation === "object"
      ? payload.taxation
      : {};

  const invoiceId = String(payload.invoiceId || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const partyStateCode =
    String(payload.partyStateCode || "").trim() ||
    (partyGst.length >= 2 && /^\d{2}/.test(partyGst)
      ? partyGst.slice(0, 2)
      : "");

  const totalQty = items.reduce((s, i) => s + Number(i.dnQty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.dnAmount || 0), 0);
  const taxAmount = Number(payload.taxAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number((grossAmount + taxAmount + roundOff).toFixed(2));

  await prisma.$executeRawUnsafe(
    `UPDATE "PreFinishingDiscountDebitNote" SET
      "ddnDate" = $3,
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
      "taxAmount" = $18,
      "roundOff" = $19,
      "netAmount" = $20,
      "itemsJson" = $21,
      "taxationJson" = $22,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.ddnDate || "").trim(),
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
    taxAmount,
    roundOff,
    netAmount,
    JSON.stringify(items),
    JSON.stringify(taxation)
  );

  await syncInvoiceDebitTotals(userId, invoiceId);

  const updated = await safeQuery(
    `SELECT * FROM "PreFinishingDiscountDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deletePreFinishingDiscountDebitNoteRepo = async (userId, id) => {
  await ensurePreFinishingDiscountDebitNoteTable();
  const existing = await safeQuery(
    `SELECT "invoiceId" FROM "PreFinishingDiscountDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  await prisma.$executeRawUnsafe(
    `DELETE FROM "PreFinishingDiscountDebitNote" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (existing && existing[0]?.invoiceId) {
    await syncInvoiceDebitTotals(userId, existing[0].invoiceId);
  }
  return { id, deleted: true };
};
