import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureOutSideJobWorkInvoiceTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "OutSideJobWorkInvoice" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "invoiceNo" TEXT NOT NULL,
      "invoiceDate" TEXT NOT NULL,
      "invoiceType" TEXT NOT NULL DEFAULT 'Tax Invoice',
      "partyBillNo" TEXT NOT NULL DEFAULT '',
      "partyChallanNos" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "partyStateCode" TEXT NOT NULL DEFAULT '',
      "brokerName" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "paymentStatus" TEXT NOT NULL DEFAULT 'Due',
      "totalQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "addLessJson" TEXT NOT NULL DEFAULT '[]',
      "challanIdsJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_outside_jw_invoice_user_id"
    ON "OutSideJobWorkInvoice" ("userId");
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
    invoiceNo: row.invoiceNo,
    invoiceDate: row.invoiceDate,
    invoiceType: row.invoiceType || "Tax Invoice",
    partyBillNo: row.partyBillNo || "",
    partyChallanNos: row.partyChallanNos || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    partyStateCode: row.partyStateCode || "",
    brokerName: row.brokerName || "",
    preparedBy: row.preparedBy || "",
    remarks: row.remarks || "",
    paymentStatus: row.paymentStatus || "Due",
    totalQty: Number(row.totalQty || 0),
    grossAmount: Number(row.grossAmount || 0),
    addLessAmount: Number(row.addLessAmount || 0),
    roundOff: Number(row.roundOff || 0),
    netAmount: Number(row.netAmount || 0),
    paidAmount: Number(row.paidAmount || 0),
    pendingAmount: Number(row.pendingAmount || 0),
    items: parseJsonArray(row.itemsJson),
    addLessItems: parseJsonArray(row.addLessJson),
    challanIds: parseJsonArray(row.challanIdsJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getOutSideJobWorkInvoicesRepo = async (userId) => {
  await ensureOutSideJobWorkInvoiceTable();

  const rows = await safeQuery(
    `SELECT * FROM "OutSideJobWorkInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );

  const invoices = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const inv of invoices) {
    const match = String(inv.invoiceNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextInvoiceNo = `PI/${fy}/${maxSeq + 1}`;

  const rawChallans = await safeQuery(
    `SELECT "id", "challanNo", "challanDate", "partyId", "partyName", "partyChallanNo", "totalQty", "itemsJson", "status"
     FROM "OutSideJobWorkChallan"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );
  const challans = (rawChallans || []).map((c) => ({
    id: c.id,
    challanNo: c.challanNo || "",
    challanDate: c.challanDate || "",
    partyId: c.partyId || "",
    partyName: c.partyName || "",
    partyChallanNo: c.partyChallanNo || "",
    totalQty: Number(c.totalQty || 0),
    status: c.status || "Pending",
    items: parseJsonArray(c.itemsJson),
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
    invoices,
    nextInvoiceNo,
    challans,
    parties,
    preparedBy,
  };
};

export const createOutSideJobWorkInvoiceRepo = async (userId, payload) => {
  await ensureOutSideJobWorkInvoiceTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "invoiceNo" FROM "OutSideJobWorkInvoice" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.invoiceNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const invoiceNo =
    String(payload.invoiceNo || "").trim() || `PI/${fy}/${maxSeq + 1}`;
  const invoiceDate = String(payload.invoiceDate || "").trim();
  const invoiceType = String(payload.invoiceType || "Tax Invoice").trim();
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
  const brokerName = String(payload.brokerName || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const addLessItems = Array.isArray(payload.addLessItems)
    ? payload.addLessItems
    : [];
  const challanIds = Array.isArray(payload.challanIds) ? payload.challanIds : [];

  const partyChallanNos = Array.from(
    new Set(
      items.map((i) => String(i.partyChallanNo || "").trim()).filter(Boolean)
    )
  ).join(", ");

  const totalQty = items.reduce((s, i) => s + Number(i.qty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.amount || 0), 0);
  const addLessAmount = Number(payload.addLessAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number(
    (grossAmount + addLessAmount + roundOff).toFixed(2)
  );
  const paidAmount = Number(payload.paidAmount || 0);
  const pendingAmount = Math.max(
    0,
    Number((netAmount - paidAmount).toFixed(2))
  );
  const paymentStatus =
    String(payload.paymentStatus || "").trim() ||
    (pendingAmount <= 0 ? "Close" : "Due");

  await prisma.$executeRawUnsafe(
    `INSERT INTO "OutSideJobWorkInvoice" (
      "id", "userId", "invoiceNo", "invoiceDate", "invoiceType",
      "partyBillNo", "partyChallanNos",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst", "partyStateCode",
      "brokerName", "preparedBy", "remarks", "paymentStatus",
      "totalQty", "grossAmount", "addLessAmount", "roundOff", "netAmount",
      "paidAmount", "pendingAmount",
      "itemsJson", "addLessJson", "challanIdsJson"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7,
      $8, $9, $10, $11, $12, $13,
      $14, $15, $16, $17,
      $18, $19, $20, $21, $22,
      $23, $24,
      $25, $26, $27
    )`,
    id,
    userId,
    invoiceNo,
    invoiceDate,
    invoiceType,
    partyBillNo,
    partyChallanNos,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGst,
    partyStateCode,
    brokerName,
    preparedBy,
    remarks,
    paymentStatus,
    totalQty,
    grossAmount,
    addLessAmount,
    roundOff,
    netAmount,
    paidAmount,
    pendingAmount,
    JSON.stringify(items),
    JSON.stringify(addLessItems),
    JSON.stringify(challanIds)
  );

  const created = await safeQuery(
    `SELECT * FROM "OutSideJobWorkInvoice" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, invoiceNo };
};

export const updateOutSideJobWorkInvoiceRepo = async (userId, id, payload) => {
  await ensureOutSideJobWorkInvoiceTable();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const addLessItems = Array.isArray(payload.addLessItems)
    ? payload.addLessItems
    : [];
  const challanIds = Array.isArray(payload.challanIds) ? payload.challanIds : [];

  const partyChallanNos = Array.from(
    new Set(
      items.map((i) => String(i.partyChallanNo || "").trim()).filter(Boolean)
    )
  ).join(", ");

  const partyGst = String(payload.partyGst || "").trim();
  const partyStateCode =
    String(payload.partyStateCode || "").trim() ||
    (partyGst.length >= 2 && /^\d{2}/.test(partyGst)
      ? partyGst.slice(0, 2)
      : "");

  const totalQty = items.reduce((s, i) => s + Number(i.qty || 0), 0);
  const grossAmount = items.reduce((s, i) => s + Number(i.amount || 0), 0);
  const addLessAmount = Number(payload.addLessAmount || 0);
  const roundOff = Number(payload.roundOff || 0);
  const netAmount = Number(
    (grossAmount + addLessAmount + roundOff).toFixed(2)
  );
  const paidAmount = Number(payload.paidAmount || 0);
  const pendingAmount = Math.max(
    0,
    Number((netAmount - paidAmount).toFixed(2))
  );
  const paymentStatus =
    String(payload.paymentStatus || "").trim() ||
    (pendingAmount <= 0 ? "Close" : "Due");

  await prisma.$executeRawUnsafe(
    `UPDATE "OutSideJobWorkInvoice" SET
      "invoiceDate" = $3,
      "invoiceType" = $4,
      "partyBillNo" = $5,
      "partyChallanNos" = $6,
      "partyId" = $7,
      "partyName" = $8,
      "partyMobile" = $9,
      "partyAddress" = $10,
      "partyGst" = $11,
      "partyStateCode" = $12,
      "brokerName" = $13,
      "preparedBy" = $14,
      "remarks" = $15,
      "paymentStatus" = $16,
      "totalQty" = $17,
      "grossAmount" = $18,
      "addLessAmount" = $19,
      "roundOff" = $20,
      "netAmount" = $21,
      "paidAmount" = $22,
      "pendingAmount" = $23,
      "itemsJson" = $24,
      "addLessJson" = $25,
      "challanIdsJson" = $26,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.invoiceDate || "").trim(),
    String(payload.invoiceType || "Tax Invoice").trim(),
    String(payload.partyBillNo || "").trim(),
    partyChallanNos,
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    String(payload.partyAddress || "").trim(),
    partyGst,
    partyStateCode,
    String(payload.brokerName || "").trim(),
    String(payload.preparedBy || "").trim(),
    String(payload.remarks || "").trim(),
    paymentStatus,
    totalQty,
    grossAmount,
    addLessAmount,
    roundOff,
    netAmount,
    paidAmount,
    pendingAmount,
    JSON.stringify(items),
    JSON.stringify(addLessItems),
    JSON.stringify(challanIds)
  );

  const updated = await safeQuery(
    `SELECT * FROM "OutSideJobWorkInvoice" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deleteOutSideJobWorkInvoiceRepo = async (userId, id) => {
  await ensureOutSideJobWorkInvoiceTable();
  await prisma.$executeRawUnsafe(
    `DELETE FROM "OutSideJobWorkInvoice" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id, deleted: true };
};
