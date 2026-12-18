import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureOutSideJobWorkOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "OutSideJobWorkOrder" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "orderDate" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "source" TEXT NOT NULL DEFAULT 'Out Side',
      "remarks" TEXT NOT NULL DEFAULT '',
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_outside_jwo_user_id"
    ON "OutSideJobWorkOrder" ("userId");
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
  const orderQty = Number(row.orderQty || 0);
  const receivedQty = Number(row.receivedQty || 0);
  const pendingQty =
    row.pendingQty !== undefined && row.pendingQty !== null
      ? Number(row.pendingQty)
      : Math.max(0, orderQty - receivedQty);
  return {
    id: row.id,
    userId: row.userId,
    orderNo: row.orderNo,
    orderDate: row.orderDate,
    lotNo: row.lotNo || "",
    productSku: row.productSku || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    orderQty,
    receivedQty,
    pendingQty,
    status: row.status || "Pending",
    source: row.source || "Out Side",
    remarks: row.remarks || "",
    items: parseJsonArray(row.itemsJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getOutSideJobWorkOrdersRepo = async (userId) => {
  await ensureOutSideJobWorkOrderTable();

  const rows = await safeQuery(
    `SELECT * FROM "OutSideJobWorkOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );

  const orders = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const o of orders) {
    const match = String(o.orderNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextOrderNo = `JWO/${fy}/${maxSeq + 1}`;

  return { orders, nextOrderNo };
};

export const createOutSideJobWorkOrderRepo = async (userId, payload) => {
  await ensureOutSideJobWorkOrderTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "orderNo" FROM "OutSideJobWorkOrder" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.orderNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const orderNo =
    String(payload.orderNo || "").trim() || `JWO/${fy}/${maxSeq + 1}`;
  const orderDate = String(payload.orderDate || "").trim();
  const lotNo = String(payload.lotNo || "").trim();
  const productSku = String(payload.productSku || "").trim();
  const partyId = String(payload.partyId || "").trim();
  const partyName = String(payload.partyName || "").trim();
  const partyMobile = String(payload.partyMobile || "").trim();
  const orderQty = Number(payload.orderQty || 0);
  const receivedQty = Number(payload.receivedQty || 0);
  const pendingQty = Math.max(0, Number((orderQty - receivedQty).toFixed(2)));
  const status =
    String(payload.status || "").trim() ||
    (receivedQty >= orderQty && orderQty > 0
      ? "Complete"
      : receivedQty > 0
        ? "Partial"
        : "Pending");
  const source = String(payload.source || "Out Side").trim();
  const remarks = String(payload.remarks || "").trim();
  const items = Array.isArray(payload.items) ? payload.items : [];

  await prisma.$executeRawUnsafe(
    `INSERT INTO "OutSideJobWorkOrder" (
      "id", "userId", "orderNo", "orderDate", "lotNo", "productSku",
      "partyId", "partyName", "partyMobile",
      "orderQty", "receivedQty", "pendingQty", "status", "source", "remarks", "itemsJson"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9,
      $10, $11, $12, $13, $14, $15, $16
    )`,
    id,
    userId,
    orderNo,
    orderDate,
    lotNo,
    productSku,
    partyId,
    partyName,
    partyMobile,
    orderQty,
    receivedQty,
    pendingQty,
    status,
    source,
    remarks,
    JSON.stringify(items)
  );

  const created = await safeQuery(
    `SELECT * FROM "OutSideJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, orderNo };
};

export const updateOutSideJobWorkOrderRepo = async (userId, id, payload) => {
  await ensureOutSideJobWorkOrderTable();

  const orderQty = Number(payload.orderQty || 0);
  const receivedQty = Number(payload.receivedQty || 0);
  const pendingQty = Math.max(0, Number((orderQty - receivedQty).toFixed(2)));

  await prisma.$executeRawUnsafe(
    `UPDATE "OutSideJobWorkOrder" SET
      "orderDate" = $3,
      "lotNo" = $4,
      "productSku" = $5,
      "partyId" = $6,
      "partyName" = $7,
      "partyMobile" = $8,
      "orderQty" = $9,
      "receivedQty" = $10,
      "pendingQty" = $11,
      "status" = $12,
      "source" = $13,
      "remarks" = $14,
      "itemsJson" = $15,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.orderDate || "").trim(),
    String(payload.lotNo || "").trim(),
    String(payload.productSku || "").trim(),
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    orderQty,
    receivedQty,
    pendingQty,
    String(payload.status || "Pending").trim() || "Pending",
    String(payload.source || "Out Side").trim(),
    String(payload.remarks || "").trim(),
    JSON.stringify(Array.isArray(payload.items) ? payload.items : [])
  );

  const updated = await safeQuery(
    `SELECT * FROM "OutSideJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deleteOutSideJobWorkOrderRepo = async (userId, id) => {
  await ensureOutSideJobWorkOrderTable();
  await prisma.$executeRawUnsafe(
    `DELETE FROM "OutSideJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id, deleted: true };
};
