import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensurePreStitchingInvoiceTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreStitchingInvoice" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "psivNo" TEXT NOT NULL,
      "invoiceDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "dueDays" INTEGER NOT NULL DEFAULT 0,
      "dueDate" TIMESTAMP(3),
      "partyBillNo" TEXT NOT NULL DEFAULT '',
      "invoiceType" TEXT NOT NULL DEFAULT 'Tax Invoice',
      "brokerName" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "partyChallanNos" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "returnIds" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "deductAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "roundOffValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "subTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "additionalExpense" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paymentStatus" TEXT NOT NULL DEFAULT 'Due',
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PreStitchingInvoice_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "dueDays" INTEGER NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "brokerName" TEXT NOT NULL DEFAULT ''
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "deductAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreStitchingInvoice" ADD COLUMN IF NOT EXISTS "roundOffValue" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PreStitchingInvoice_userId_idx" ON "PreStitchingInvoice" ("userId")
  `);
  tableEnsured = true;
}

const PSIV_SELECT_COLS = `
  "id", "userId", "psivNo", "invoiceDate", "dueDays", "dueDate",
  "partyBillNo", "invoiceType", "brokerName",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "partyChallanNos", "returnIds", "items",
  "qty", "grossAmount", "deductAmount", "addLessAmount", "roundOff", "roundOffValue",
  "subTotal", "taxAmount", "additionalExpense", "netAmount", "paidAmount",
  "paymentStatus", "remarks", "preparedBy", "checkedBy",
  "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextPsivNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `PSIV/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "psivNo" FROM "PreStitchingInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.psivNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function fetchPartiesSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address",
              COALESCE("gstin", '') AS "gstin"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchLotsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "partyName", "status", "startDate"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchPreStitchingReturnsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "psrNo", "returnDate", "worksiteType", "processName", "partyChallanNo", "processRate",
              "lotNo", "productSku", "partyId", "partyName", "lots", "bundles", "bundleCount",
              "returnQty", "shortQty", "totalAmount", "status"
       FROM "PreStitchingReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchPreparedBySafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    );
    if (Array.isArray(rows) && rows[0]) {
      return String(rows[0].fullName || rows[0].username || rows[0].email || "").trim();
    }
    return "";
  } catch {
    return "";
  }
}

async function fetchUsersSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC`,
      userId
    );
    return (Array.isArray(rows) ? rows : [])
      .map((u) => ({
        id: u.id,
        name: String(u.fullName || u.username || u.email || "").trim(),
      }))
      .filter((u) => u.name);
  } catch {
    return [];
  }
}

function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function resolvePaymentStatus(netAmount, paidAmount, explicit) {
  if (explicit === "Close" || explicit === "Closed") return "Close";
  if (netAmount > 0 && paidAmount >= netAmount) return "Close";
  if (paidAmount > 0 && paidAmount < netAmount) return "Partial";
  return "Due";
}

export async function getPreStitchingInvoicesRepo(userId) {
  await ensurePreStitchingInvoiceTable();

  const [
    invoices,
    nextPsivNo,
    parties,
    lots,
    preStitchingReturns,
    preparedBy,
    users,
  ] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${PSIV_SELECT_COLS} FROM "PreStitchingInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    computeNextPsivNo(userId),
    fetchPartiesSafely(userId),
    fetchLotsSafely(userId),
    fetchPreStitchingReturnsSafely(userId),
    fetchPreparedBySafely(userId),
    fetchUsersSafely(userId),
  ]);

  return {
    invoices: Array.isArray(invoices) ? invoices : [],
    nextPsivNo,
    parties,
    lots,
    preStitchingReturns,
    preparedBy,
    users,
  };
}

export async function createPreStitchingInvoiceRepo(userId, payload) {
  await ensurePreStitchingInvoiceTable();

  const id = crypto.randomUUID();
  const psivNo =
    payload.psivNo && String(payload.psivNo).trim()
      ? String(payload.psivNo).trim()
      : await computeNextPsivNo(userId);

  const invoiceDate = parseDateOrNull(payload.invoiceDate) || new Date();
  const dueDays = Number.isFinite(Number(payload.dueDays)) ? Number(payload.dueDays) : 0;
  const dueDate = parseDateOrNull(payload.dueDate);
  const partyBillNo = String(payload.partyBillNo || "").trim();
  const invoiceType = String(payload.invoiceType || "Tax Invoice").trim() || "Tax Invoice";
  const brokerName = String(payload.brokerName || "").trim();

  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const partyChallanNos = Array.isArray(payload.partyChallanNos)
    ? payload.partyChallanNos
    : [];
  const returnIds = Array.isArray(payload.returnIds) ? payload.returnIds : [];
  const items = Array.isArray(payload.items) ? payload.items : [];

  const computedQty = items.reduce((s, it) => s + (Number(it?.qty) || 0), 0);
  const computedSubTotal = items.reduce(
    (s, it) => s + (Number(it?.qty) || 0) * (Number(it?.rate) || 0),
    0
  );
  const computedTax = items.reduce((s, it) => {
    const base = (Number(it?.qty) || 0) * (Number(it?.rate) || 0);
    return s + (base * (Number(it?.taxPct) || 0)) / 100;
  }, 0);

  const qty =
    Number.isFinite(Number(payload.qty)) && Number(payload.qty) >= 0
      ? Number(payload.qty)
      : computedQty;
  const grossAmount = Number.isFinite(Number(payload.grossAmount))
    ? Number(payload.grossAmount)
    : computedSubTotal;
  const deductAmount = Number(payload.deductAmount) || 0;
  const addLessAmount = Number(payload.addLessAmount) || 0;
  const roundOff = Number(payload.roundOff) || 0;
  const roundOffValue = Number(payload.roundOffValue) || 0;
  const subTotal =
    Number.isFinite(Number(payload.subTotal)) && Number(payload.subTotal) >= 0
      ? Number(payload.subTotal)
      : computedSubTotal;
  const taxAmount =
    Number.isFinite(Number(payload.taxAmount)) && Number(payload.taxAmount) >= 0
      ? Number(payload.taxAmount)
      : computedTax;
  const additionalExpense = Number(payload.additionalExpense) || 0;
  const netAmount =
    Number.isFinite(Number(payload.netAmount)) && Number(payload.netAmount) >= 0
      ? Number(payload.netAmount)
      : grossAmount - deductAmount + addLessAmount + roundOffValue + taxAmount + additionalExpense;
  const paidAmount = Number(payload.paidAmount) || 0;
  const paymentStatus = resolvePaymentStatus(
    netAmount,
    paidAmount,
    payload.paymentStatus
  );

  const preparedByDefault = await fetchPreparedBySafely(userId);
  const preparedBy = String(payload.preparedBy || preparedByDefault || "").trim();
  const checkedBy = String(payload.checkedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "PreStitchingInvoice" (
      "id", "userId", "psivNo", "invoiceDate", "dueDays", "dueDate",
      "partyBillNo", "invoiceType", "brokerName",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "partyChallanNos", "returnIds", "items",
      "qty", "grossAmount", "deductAmount", "addLessAmount", "roundOff", "roundOffValue",
      "subTotal", "taxAmount", "additionalExpense", "netAmount", "paidAmount",
      "paymentStatus", "remarks", "preparedBy", "checkedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9,
      $10, $11, $12, $13, $14,
      $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb,
      $19, $20, $21, $22, $23, $24,
      $25, $26, $27, $28, $29,
      $30, $31, $32, $33,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${PSIV_SELECT_COLS}`,
    id,
    userId,
    psivNo,
    invoiceDate,
    dueDays,
    dueDate,
    partyBillNo,
    invoiceType,
    brokerName,
    payload.partyId ? String(payload.partyId) : null,
    payload.partyName ? String(payload.partyName) : null,
    payload.partyMobile ? String(payload.partyMobile) : null,
    payload.partyAddress ? String(payload.partyAddress) : null,
    payload.partyGstin ? String(payload.partyGstin) : null,
    JSON.stringify(lots),
    JSON.stringify(partyChallanNos),
    JSON.stringify(returnIds),
    JSON.stringify(items),
    qty,
    grossAmount,
    deductAmount,
    addLessAmount,
    roundOff,
    roundOffValue,
    subTotal,
    taxAmount,
    additionalExpense,
    netAmount,
    paidAmount,
    paymentStatus,
    remarks,
    preparedBy,
    checkedBy
  );

  return Array.isArray(inserted) ? inserted[0] : inserted;
}

export async function updatePreStitchingInvoiceRepo(userId, id, payload) {
  await ensurePreStitchingInvoiceTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${PSIV_SELECT_COLS} FROM "PreStitchingInvoice" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Pre Stitching Invoice not found");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];

  const psivNo =
    payload.psivNo !== undefined && String(payload.psivNo).trim()
      ? String(payload.psivNo).trim()
      : current.psivNo;
  const invoiceDate =
    payload.invoiceDate !== undefined
      ? parseDateOrNull(payload.invoiceDate) || current.invoiceDate
      : current.invoiceDate;
  const dueDays =
    payload.dueDays !== undefined ? Number(payload.dueDays) || 0 : Number(current.dueDays) || 0;
  const dueDate =
    payload.dueDate !== undefined ? parseDateOrNull(payload.dueDate) : current.dueDate;
  const partyBillNo =
    payload.partyBillNo !== undefined
      ? String(payload.partyBillNo || "").trim()
      : current.partyBillNo;
  const invoiceType =
    payload.invoiceType !== undefined
      ? String(payload.invoiceType || "Tax Invoice").trim()
      : current.invoiceType;
  const brokerName =
    payload.brokerName !== undefined
      ? String(payload.brokerName || "").trim()
      : current.brokerName || "";

  const lots = Array.isArray(payload.lots) ? payload.lots : current.lots || [];
  const partyChallanNos = Array.isArray(payload.partyChallanNos)
    ? payload.partyChallanNos
    : current.partyChallanNos || [];
  const returnIds = Array.isArray(payload.returnIds)
    ? payload.returnIds
    : current.returnIds || [];
  const items = Array.isArray(payload.items) ? payload.items : current.items || [];

  const qty =
    payload.qty !== undefined
      ? Number(payload.qty) || 0
      : items.reduce((s, it) => s + (Number(it?.qty) || 0), 0);
  const grossAmount =
    payload.grossAmount !== undefined
      ? Number(payload.grossAmount) || 0
      : Number(current.grossAmount) || 0;
  const deductAmount =
    payload.deductAmount !== undefined
      ? Number(payload.deductAmount) || 0
      : Number(current.deductAmount) || 0;
  const addLessAmount =
    payload.addLessAmount !== undefined
      ? Number(payload.addLessAmount) || 0
      : Number(current.addLessAmount) || 0;
  const roundOff =
    payload.roundOff !== undefined
      ? Number(payload.roundOff) || 0
      : Number(current.roundOff) || 0;
  const roundOffValue =
    payload.roundOffValue !== undefined
      ? Number(payload.roundOffValue) || 0
      : Number(current.roundOffValue) || 0;
  const subTotal =
    payload.subTotal !== undefined
      ? Number(payload.subTotal) || 0
      : Number(current.subTotal) || 0;
  const taxAmount =
    payload.taxAmount !== undefined
      ? Number(payload.taxAmount) || 0
      : Number(current.taxAmount) || 0;
  const additionalExpense =
    payload.additionalExpense !== undefined
      ? Number(payload.additionalExpense) || 0
      : Number(current.additionalExpense) || 0;
  const netAmount =
    payload.netAmount !== undefined
      ? Number(payload.netAmount) || 0
      : Number(current.netAmount) || 0;
  const paidAmount =
    payload.paidAmount !== undefined
      ? Number(payload.paidAmount) || 0
      : Number(current.paidAmount) || 0;
  const paymentStatus = resolvePaymentStatus(
    netAmount,
    paidAmount,
    payload.paymentStatus
  );

  const partyId =
    payload.partyId !== undefined
      ? payload.partyId
        ? String(payload.partyId)
        : null
      : current.partyId;
  const partyName =
    payload.partyName !== undefined
      ? payload.partyName
        ? String(payload.partyName)
        : null
      : current.partyName;
  const partyMobile =
    payload.partyMobile !== undefined
      ? payload.partyMobile
        ? String(payload.partyMobile)
        : null
      : current.partyMobile;
  const partyAddress =
    payload.partyAddress !== undefined
      ? payload.partyAddress
        ? String(payload.partyAddress)
        : null
      : current.partyAddress;
  const partyGstin =
    payload.partyGstin !== undefined
      ? payload.partyGstin
        ? String(payload.partyGstin)
        : null
      : current.partyGstin;

  const remarks =
    payload.remarks !== undefined ? String(payload.remarks || "").trim() : current.remarks;
  const preparedBy =
    payload.preparedBy !== undefined
      ? String(payload.preparedBy || "").trim()
      : current.preparedBy;
  const checkedBy =
    payload.checkedBy !== undefined
      ? String(payload.checkedBy || "").trim()
      : current.checkedBy || "";

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "PreStitchingInvoice"
     SET
       "psivNo" = $3,
       "invoiceDate" = $4,
       "dueDays" = $5,
       "dueDate" = $6,
       "partyBillNo" = $7,
       "invoiceType" = $8,
       "brokerName" = $9,
       "partyId" = $10,
       "partyName" = $11,
       "partyMobile" = $12,
       "partyAddress" = $13,
       "partyGstin" = $14,
       "lots" = $15::jsonb,
       "partyChallanNos" = $16::jsonb,
       "returnIds" = $17::jsonb,
       "items" = $18::jsonb,
       "qty" = $19,
       "grossAmount" = $20,
       "deductAmount" = $21,
       "addLessAmount" = $22,
       "roundOff" = $23,
       "roundOffValue" = $24,
       "subTotal" = $25,
       "taxAmount" = $26,
       "additionalExpense" = $27,
       "netAmount" = $28,
       "paidAmount" = $29,
       "paymentStatus" = $30,
       "remarks" = $31,
       "preparedBy" = $32,
       "checkedBy" = $33,
       "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${PSIV_SELECT_COLS}`,
    id,
    userId,
    psivNo,
    invoiceDate,
    dueDays,
    dueDate,
    partyBillNo,
    invoiceType,
    brokerName,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(lots),
    JSON.stringify(partyChallanNos),
    JSON.stringify(returnIds),
    JSON.stringify(items),
    qty,
    grossAmount,
    deductAmount,
    addLessAmount,
    roundOff,
    roundOffValue,
    subTotal,
    taxAmount,
    additionalExpense,
    netAmount,
    paidAmount,
    paymentStatus,
    remarks,
    preparedBy,
    checkedBy
  );

  return Array.isArray(updated) ? updated[0] : updated;
}

export async function deletePreStitchingInvoiceRepo(userId, id) {
  await ensurePreStitchingInvoiceTable();

  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "PreStitchingInvoice" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Pre Stitching Invoice not found");
    err.statusCode = 404;
    throw err;
  }
  return { id };
}
