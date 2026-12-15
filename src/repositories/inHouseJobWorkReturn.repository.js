import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureInHouseJobWorkOrderTable } from "./inHouseJobWorkOrder.repository.js";
import { ensureInHouseJobWorkLayerReturnTable } from "./inHouseJobWorkLayerReturn.repository.js";

let tableEnsured = false;

export async function ensureInHouseJobWorkReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "InHouseJobWorkReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "returnNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "entryMode" TEXT NOT NULL DEFAULT 'Manual',
      "orderId" TEXT,
      "orderNo" TEXT NOT NULL DEFAULT '',
      "designSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "batches" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalItems" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalShortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "InHouseJobWorkReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "InHouseJobWorkReturn_userId_idx" ON "InHouseJobWorkReturn" ("userId")`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "InHouseJobWorkReturn" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'Open'`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "returnNo", "returnDate", "entryMode", "status",
  "orderId", "orderNo", "designSku",
  "partyId", "partyName", "partyMobile", "partyAddress",
  "batches", "items",
  "totalItems", "totalReturnQty", "totalShortQty", "totalAmount",
  "remarks", "preparedBy", "checkedBy",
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

async function computeNextReturnNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `IHJWR/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "returnNo" FROM "InHouseJobWorkReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.returnNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

export async function getInHouseJobWorkReturnsRepo(userId) {
  await ensureInHouseJobWorkReturnTable();
  await ensureInHouseJobWorkOrderTable().catch(() => {});
  await ensureInHouseJobWorkLayerReturnTable().catch(() => {});

  const [records, orders, layerReturns, parties, users, nextReturnNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "InHouseJobWorkReturn" WHERE "userId" = $1 ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "orderNo", "orderDate", "partyId", "partyName", "items", "orderQty", "status"
       FROM "InHouseJobWorkOrder"
       WHERE "userId" = $1
       ORDER BY "orderDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnNo", "returnDate", "orderId", "orderNo", "designSku", "partyId", "partyName", "layers"
       FROM "InHouseJobWorkLayerReturn"
       WHERE "userId" = $1
       ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email"
       FROM "User"
       WHERE "id" = $1 OR "ownerId" = $1
       ORDER BY "fullName" ASC NULLS LAST
       LIMIT 50`,
      userId
    ),
    computeNextReturnNo(userId),
  ]);

  const currentUser = users.find((u) => u.id === userId);
  const preparedBy = cleanText(
    currentUser?.fullName || currentUser?.username || currentUser?.email
  );
  const userOptions = users.map((u) => ({
    id: u.id,
    name: cleanText(u.fullName || u.username || u.email) || "User",
    username: cleanText(u.username),
    email: cleanText(u.email),
  }));

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      totalItems: Number(r.totalItems || 0),
      totalReturnQty: Number(r.totalReturnQty || 0),
      totalShortQty: Number(r.totalShortQty || 0),
      totalAmount: Number(r.totalAmount || 0),
    })),
    orders: orders.map((o) => ({
      ...o,
      orderQty: Number(o.orderQty || 0),
    })),
    layerReturns,
    parties,
    users: userOptions,
    preparedBy,
    nextReturnNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const batches = (Array.isArray(payload.batches) ? payload.batches : []).map((b, idx) => ({
    id: cleanText(b?.id) || `batch-${idx}-${Date.now()}`,
    selected: Boolean(b?.selected),
    batchNo: cleanText(b?.batchNo) || String(idx + 1),
    date: cleanText(b?.date),
    noOfTaka: safeNumber(b?.noOfTaka),
    noOfLayer: safeNumber(b?.noOfLayer),
    layerPerPcs: safeNumber(b?.layerPerPcs),
    layerConfig: cleanText(b?.layerConfig),
    cutQty: safeNumber(b?.cutQty),
  }));

  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const bundleDetails = (Array.isArray(it?.bundleDetails) ? it.bundleDetails : []).map((b, bIdx) => {
      const noOfBundle = safeNumber(b?.noOfBundle);
      const pcsPerBundle = safeNumber(b?.pcsPerBundle);
      const totalQty = Number((noOfBundle * pcsPerBundle).toFixed(2));
      return {
        id: cleanText(b?.id) || `bundle-${idx}-${bIdx}-${Date.now()}`,
        noOfBundle,
        pcsPerBundle,
        totalQty,
        shortQty: safeNumber(b?.shortQty),
      };
    });
    const orderQty = safeNumber(it?.orderQty);
    const hasBundles = bundleDetails.length > 0;
    const noOfItems = hasBundles
      ? Number(bundleDetails.reduce((s, b) => s + b.noOfBundle, 0).toFixed(2))
      : safeNumber(it?.noOfItems);
    const receivedQty = hasBundles
      ? Number(bundleDetails.reduce((s, b) => s + b.totalQty, 0).toFixed(2))
      : safeNumber(it?.receivedQty);
    const shortQty = hasBundles
      ? Number(bundleDetails.reduce((s, b) => s + b.shortQty, 0).toFixed(2))
      : safeNumber(it?.shortQty);
    const pendingQty = Number(Math.max(0, orderQty - receivedQty - shortQty).toFixed(2));
    const rate = safeNumber(it?.rate);
    const amount = Number((receivedQty * rate).toFixed(2));
    return {
      id: cleanText(it?.id) || `ret-item-${idx}-${Date.now()}`,
      size: cleanText(it?.size),
      orderQty,
      pendingQty,
      detail: cleanText(it?.detail),
      noOfItems,
      receivedQty,
      shortQty,
      rate,
      amount,
      bundleDetails,
    };
  });

  const totalItems = Number(items.reduce((s, it) => s + it.noOfItems, 0).toFixed(2));
  const totalReturnQty = Number(items.reduce((s, it) => s + it.receivedQty, 0).toFixed(2));
  const totalShortQty = Number(items.reduce((s, it) => s + it.shortQty, 0).toFixed(2));
  const totalAmount = Number(items.reduce((s, it) => s + it.amount, 0).toFixed(2));

  return {
    returnDate: parseDate(payload.returnDate) || new Date(),
    entryMode: cleanText(payload.entryMode) || "Manual",
    status: cleanText(payload.status) || "Open",
    orderId: cleanText(payload.orderId) || null,
    orderNo: cleanText(payload.orderNo),
    designSku: cleanText(payload.designSku),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    batches,
    items,
    totalItems,
    totalReturnQty,
    totalShortQty,
    totalAmount,
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
    checkedBy: cleanText(payload.checkedBy),
  };
}

export async function createInHouseJobWorkReturnRepo(userId, payload = {}) {
  await ensureInHouseJobWorkReturnTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const returnNo = cleanText(payload.returnNo) || (await computeNextReturnNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "InHouseJobWorkReturn" (
      "id", "userId", "returnNo", "returnDate", "entryMode", "status",
      "orderId", "orderNo", "designSku",
      "partyId", "partyName", "partyMobile", "partyAddress",
      "batches", "items",
      "totalItems", "totalReturnQty", "totalShortQty", "totalAmount",
      "remarks", "preparedBy", "checkedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,
      $10,$11,$12,$13,
      $14::jsonb,$15::jsonb,
      $16,$17,$18,$19,
      $20,$21,$22,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    returnNo,
    data.returnDate,
    data.entryMode,
    data.status,
    data.orderId,
    data.orderNo,
    data.designSku,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.batches),
    JSON.stringify(data.items),
    data.totalItems,
    data.totalReturnQty,
    data.totalShortQty,
    data.totalAmount,
    data.remarks,
    data.preparedBy,
    data.checkedBy
  );
  return inserted[0];
}

export async function updateInHouseJobWorkReturnRepo(userId, id, payload = {}) {
  await ensureInHouseJobWorkReturnTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "InHouseJobWorkReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Job Work Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "InHouseJobWorkReturn"
     SET "returnDate"=$3, "entryMode"=$4, "status"=$5, "orderId"=$6, "orderNo"=$7, "designSku"=$8,
         "partyId"=$9, "partyName"=$10, "partyMobile"=$11, "partyAddress"=$12,
         "batches"=$13::jsonb, "items"=$14::jsonb,
         "totalItems"=$15, "totalReturnQty"=$16, "totalShortQty"=$17, "totalAmount"=$18,
         "remarks"=$19, "preparedBy"=$20, "checkedBy"=$21,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.returnDate,
    data.entryMode,
    data.status,
    data.orderId,
    data.orderNo,
    data.designSku,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.batches),
    JSON.stringify(data.items),
    data.totalItems,
    data.totalReturnQty,
    data.totalShortQty,
    data.totalAmount,
    data.remarks,
    data.preparedBy,
    data.checkedBy
  );
  return updated[0];
}

export async function deleteInHouseJobWorkReturnRepo(userId, id) {
  await ensureInHouseJobWorkReturnTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "InHouseJobWorkReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Job Work Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
