import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureInHouseJobWorkOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "InHouseJobWorkOrder" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "processName" TEXT NOT NULL DEFAULT '',
      "processType" TEXT NOT NULL DEFAULT 'Process Trim',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "consumptionDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "expRequiredDate" TIMESTAMP(3),
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "InHouseJobWorkOrder_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "InHouseJobWorkOrder_userId_idx" ON "InHouseJobWorkOrder" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "orderNo", "orderDate", "processName", "processType",
  "partyId", "partyName", "partyMobile", "partyAddress",
  "items", "consumptionDetails", "orderQty", "totalAmount",
  "expRequiredDate", "status", "remarks", "preparedBy",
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
const parseDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

async function computeNextOrderNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `IHJWO/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "orderNo" FROM "InHouseJobWorkOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.orderNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getInHouseJobWorkOrdersRepo(userId) {
  await ensureInHouseJobWorkOrderTable();
  const [records, parties, users, nextOrderNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "InHouseJobWorkOrder" WHERE "userId" = $1 ORDER BY "orderDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address"
       FROM "Party" WHERE "userId" = $1 AND "isActive" = true ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id" = $1 OR "ownerId" = $1 LIMIT 20`,
      userId
    ),
    computeNextOrderNo(userId),
  ]);

  const currentUser = users.find((u) => u.id === userId);
  const preparedBy = cleanText(currentUser?.fullName || currentUser?.username || currentUser?.email);

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      orderQty: Number(r.orderQty || 0),
      totalAmount: Number(r.totalAmount || 0),
    })),
    parties,
    preparedBy,
    nextOrderNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const qty = safeNumber(it?.orderQty);
    const rate = safeNumber(it?.rate);
    return {
      id: cleanText(it?.id) || `item-${idx}-${Date.now()}`,
      designSku: cleanText(it?.designSku),
      unit: cleanText(it?.unit) || "PCS",
      realStock: safeNumber(it?.realStock),
      availableStock: safeNumber(it?.availableStock),
      orderQty: qty,
      rate,
      amount: Number((qty * rate).toFixed(2)),
    };
  });

  const consumptionDetails = (Array.isArray(payload.consumptionDetails) ? payload.consumptionDetails : []).map(
    (c, idx) => ({
      id: cleanText(c?.id) || `cons-${idx}-${Date.now()}`,
      designMaterial: cleanText(c?.designMaterial),
      materialName: cleanText(c?.materialName),
      color: cleanText(c?.color),
      consumptionRate: safeNumber(c?.consumptionRate),
      width: cleanText(c?.width),
      gsm: cleanText(c?.gsm),
      partyAvailableStock: safeNumber(c?.partyAvailableStock),
      realStock: safeNumber(c?.realStock),
      availableStock: safeNumber(c?.availableStock),
    })
  );

  const orderQty = items.reduce((s, it) => s + it.orderQty, 0);
  const totalAmount = items.reduce((s, it) => s + it.amount, 0);

  return {
    orderDate: parseDate(payload.orderDate) || new Date(),
    processName: cleanText(payload.processName) || "Pocketing",
    processType: cleanText(payload.processType) || "Process Trim",
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    items,
    consumptionDetails,
    orderQty,
    totalAmount,
    expRequiredDate: parseDate(payload.expRequiredDate),
    status: cleanText(payload.status) || "Pending",
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
  };
}

export async function createInHouseJobWorkOrderRepo(userId, payload = {}) {
  await ensureInHouseJobWorkOrderTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length || data.orderQty <= 0) {
    const err = new Error("Add at least one order item with Order Qty > 0.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const orderNo = cleanText(payload.orderNo) || (await computeNextOrderNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "InHouseJobWorkOrder" (
      "id", "userId", "orderNo", "orderDate", "processName", "processType",
      "partyId", "partyName", "partyMobile", "partyAddress",
      "items", "consumptionDetails", "orderQty", "totalAmount",
      "expRequiredDate", "status", "remarks", "preparedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,$10,
      $11::jsonb,$12::jsonb,$13,$14,
      $15,$16,$17,$18,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    orderNo,
    data.orderDate,
    data.processName,
    data.processType,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.items),
    JSON.stringify(data.consumptionDetails),
    data.orderQty,
    data.totalAmount,
    data.expRequiredDate,
    data.status,
    data.remarks,
    data.preparedBy
  );
  return inserted[0];
}

export async function updateInHouseJobWorkOrderRepo(userId, id, payload = {}) {
  await ensureInHouseJobWorkOrderTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "InHouseJobWorkOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Job Work Order not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "InHouseJobWorkOrder"
     SET "orderDate"=$3, "processName"=$4, "processType"=$5,
         "partyId"=$6, "partyName"=$7, "partyMobile"=$8, "partyAddress"=$9,
         "items"=$10::jsonb, "consumptionDetails"=$11::jsonb, "orderQty"=$12, "totalAmount"=$13,
         "expRequiredDate"=$14, "status"=$15, "remarks"=$16, "preparedBy"=$17,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.orderDate,
    data.processName,
    data.processType,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.items),
    JSON.stringify(data.consumptionDetails),
    data.orderQty,
    data.totalAmount,
    data.expRequiredDate,
    data.status,
    data.remarks,
    data.preparedBy
  );
  return updated[0];
}

export async function deleteInHouseJobWorkOrderRepo(userId, id) {
  await ensureInHouseJobWorkOrderTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "InHouseJobWorkOrder" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Job Work Order not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
