import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensurePreFinishingInvoiceTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreFinishingInvoice" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "pfivNo" TEXT NOT NULL,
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
      "addLessBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb,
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
      CONSTRAINT "PreFinishingInvoice_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "dueDays" INTEGER NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "brokerName" TEXT NOT NULL DEFAULT ''
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "grossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "deductAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "addLessAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "roundOff" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "roundOffValue" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PreFinishingInvoice" ADD COLUMN IF NOT EXISTS "addLessBreakdown" JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PreFinishingInvoice_userId_idx" ON "PreFinishingInvoice" ("userId")
  `);
  tableEnsured = true;
}

const PFIV_SELECT_COLS = `
  "id", "userId", "pfivNo", "invoiceDate", "dueDays", "dueDate",
  "partyBillNo", "invoiceType", "brokerName",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "partyChallanNos", "returnIds", "items", "addLessBreakdown",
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

async function computeNextPfivNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `PFIV/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "pfivNo" FROM "PreFinishingInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.pfivNo || "");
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

async function fetchPreFinishingReturnsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "pfrNo", "returnDate", "processName", "processRate",
              "lotNo", "productSku", "partyId", "partyName", "lots", "bundles",
              "returnQty", "shortQty", "status"
       FROM "PreFinishingReturn"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return (Array.isArray(rows) ? rows : []).map((row) => {
      const bundles = Array.isArray(row.bundles) ? row.bundles : [];
      const lotMap = new Map();
      for (const bundle of bundles) {
        const key = `${bundle.lotNo || row.lotNo || ""}::${bundle.productSku || row.productSku || ""}`;
        const current = lotMap.get(key) || {
          lotNo: bundle.lotNo || row.lotNo || "",
          productSku: bundle.productSku || row.productSku || "",
          returnQty: 0,
          shortQty: 0,
        };
        current.returnQty += Number(bundle.returnQty) || 0;
        current.shortQty += Number(bundle.shortQty) || 0;
        lotMap.set(key, current);
      }
      const lots = lotMap.size
        ? Array.from(lotMap.values())
        : [{
            lotNo: row.lotNo || "",
            productSku: row.productSku || "",
            returnQty: Number(row.returnQty) || 0,
            shortQty: Number(row.shortQty) || 0,
          }];
      return {
        ...row,
        partyChallanNo: "",
        returnQty: lots.reduce((sum, lot) => sum + lot.returnQty, 0),
        shortQty: lots.reduce((sum, lot) => sum + lot.shortQty, 0),
        lots,
      };
    });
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

async function ensureReturnsAreUnbilled(userId, returnIds, excludeInvoiceId = null) {
  const ids = Array.from(new Set((Array.isArray(returnIds) ? returnIds : []).map(String)));
  if (!ids.length) return;
  const validReturns = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "PreFinishingReturn" WHERE "userId" = $1`,
    userId
  );
  const validReturnIds = new Set((Array.isArray(validReturns) ? validReturns : []).map((row) => String(row.id)));
  if (ids.some((id) => !validReturnIds.has(id))) {
    const err = new Error("One or more selected Pre Finishing returns could not be found");
    err.statusCode = 400;
    throw err;
  }
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "id", "returnIds" FROM "PreFinishingInvoice" WHERE "userId" = $1 AND ($2::text IS NULL OR "id" <> $2)`,
    userId,
    excludeInvoiceId
  );
  const requested = new Set(ids);
  const duplicate = (Array.isArray(rows) ? rows : []).some((row) => {
    const billedIds = Array.isArray(row.returnIds) ? row.returnIds : [];
    return billedIds.some((id) => requested.has(String(id)));
  });
  if (duplicate) {
    const err = new Error("One or more selected returns are already included in another invoice");
    err.statusCode = 409;
    throw err;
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

export async function getPreFinishingInvoicesRepo(userId) {
  await ensurePreFinishingInvoiceTable();

  const [
    invoices,
    nextPfivNo,
    parties,
    lots,
    preFinishingReturns,
    preparedBy,
    users,
  ] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${PFIV_SELECT_COLS} FROM "PreFinishingInvoice" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    computeNextPfivNo(userId),
    fetchPartiesSafely(userId),
    fetchLotsSafely(userId),
    fetchPreFinishingReturnsSafely(userId),
    fetchPreparedBySafely(userId),
    fetchUsersSafely(userId),
  ]);

  return {
    invoices: Array.isArray(invoices) ? invoices : [],
    nextPfivNo,
    parties,
    lots,
    preFinishingReturns,
    preparedBy,
    users,
  };
}

export async function createPreFinishingInvoiceRepo(userId, payload) {
  await ensurePreFinishingInvoiceTable();

  const id = crypto.randomUUID();
  const pfivNo =
    payload.pfivNo && String(payload.pfivNo).trim()
      ? String(payload.pfivNo).trim()
      : await computeNextPfivNo(userId);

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
  await ensureReturnsAreUnbilled(userId, returnIds);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const addLessBreakdown = payload.addLessBreakdown && typeof payload.addLessBreakdown === "object"
    ? payload.addLessBreakdown
    : {};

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
    `INSERT INTO "PreFinishingInvoice" (
      "id", "userId", "pfivNo", "invoiceDate", "dueDays", "dueDate",
      "partyBillNo", "invoiceType", "brokerName",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "partyChallanNos", "returnIds", "items", "addLessBreakdown",
      "qty", "grossAmount", "deductAmount", "addLessAmount", "roundOff", "roundOffValue",
      "subTotal", "taxAmount", "additionalExpense", "netAmount", "paidAmount",
      "paymentStatus", "remarks", "preparedBy", "checkedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9,
      $10, $11, $12, $13, $14,
      $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
      $20, $21, $22, $23, $24, $25,
      $26, $27, $28, $29, $30,
      $31, $32, $33, $34,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING ${PFIV_SELECT_COLS}`,
    id,
    userId,
    pfivNo,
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
    JSON.stringify(addLessBreakdown),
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

export async function updatePreFinishingInvoiceRepo(userId, id, payload) {
  await ensurePreFinishingInvoiceTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${PFIV_SELECT_COLS} FROM "PreFinishingInvoice" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Pre Finishing Invoice not found");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];

  const pfivNo =
    payload.pfivNo !== undefined && String(payload.pfivNo).trim()
      ? String(payload.pfivNo).trim()
      : current.pfivNo;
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
  await ensureReturnsAreUnbilled(userId, returnIds, id);
  const items = Array.isArray(payload.items) ? payload.items : current.items || [];
  const addLessBreakdown = payload.addLessBreakdown && typeof payload.addLessBreakdown === "object"
    ? payload.addLessBreakdown
    : current.addLessBreakdown || {};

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
    `UPDATE "PreFinishingInvoice"
     SET
       "pfivNo" = $3,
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
       "addLessBreakdown" = $19::jsonb,
       "qty" = $20,
       "grossAmount" = $21,
       "deductAmount" = $22,
       "addLessAmount" = $23,
       "roundOff" = $24,
       "roundOffValue" = $25,
       "subTotal" = $26,
       "taxAmount" = $27,
       "additionalExpense" = $28,
       "netAmount" = $29,
       "paidAmount" = $30,
       "paymentStatus" = $31,
       "remarks" = $32,
       "preparedBy" = $33,
       "checkedBy" = $34,
       "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${PFIV_SELECT_COLS}`,
    id,
    userId,
    pfivNo,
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
    JSON.stringify(addLessBreakdown),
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

export async function deletePreFinishingInvoiceRepo(userId, id) {
  await ensurePreFinishingInvoiceTable();

  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "PreFinishingInvoice" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || deleted.length === 0) {
    const err = new Error("Pre Finishing Invoice not found");
    err.statusCode = 404;
    throw err;
  }
  return { id };
}
