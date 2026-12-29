import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePurchaseIndraftTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PurchaseIndraft" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "indraftNo" TEXT NOT NULL,
      "indraftDate" TEXT NOT NULL,
      "partyChallanNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "orderIdsJson" TEXT NOT NULL DEFAULT '[]',
      "orderNosJson" TEXT NOT NULL DEFAULT '[]',
      "salesQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "barcodesJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_purchase_indraft_user_id"
    ON "PurchaseIndraft" ("userId");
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
    indraftNo: row.indraftNo,
    indraftDate: row.indraftDate,
    partyChallanNo: row.partyChallanNo || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    orderIds: parseJsonArray(row.orderIdsJson),
    orderNos: parseJsonArray(row.orderNosJson),
    salesQty: Number(row.salesQty || 0),
    receivedQty: Number(row.receivedQty || 0),
    totalAmount: Number(row.totalAmount || 0),
    status: row.status || "Pending",
    preparedBy: row.preparedBy || "",
    remarks: row.remarks || "",
    items: parseJsonArray(row.itemsJson),
    barcodes: parseJsonArray(row.barcodesJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getPurchaseIndraftsRepo = async (userId) => {
  await ensurePurchaseIndraftTable();

  const rows = await safeQuery(
    `SELECT * FROM "PurchaseIndraft" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );
  const indrafts = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const r of indrafts) {
    const match = String(r.indraftNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextIndraftNo = `PFID/${fy}/${maxSeq + 1}`;

  let purchaseOrders = [];
  try {
    purchaseOrders = await prisma.purchaseOrder.findMany({
      where: { userId },
      include: { items: { orderBy: { itemNo: "asc" } } },
      orderBy: { orderDate: "desc" },
    });
  } catch {
    purchaseOrders = [];
  }

  const pendingOrders = (purchaseOrders || []).map((po) => ({
    id: po.id,
    orderNo: po.orderNo,
    orderDate: po.orderDate,
    partyId: po.supplierId || "",
    partyName: po.supplierName || "",
    status: po.status || "Pending",
    totalOrderedQty: Number(po.totalOrderedQty || 0),
    totalPendingQty: Number(po.totalPendingQty || 0),
    items: (po.items || []).map((it) => ({
      id: it.id,
      sku: it.sku || "",
      name: it.name || "",
      size: it.size || "",
      orderedQty: Number(it.orderedQty || 0),
      receivedQty: Number(it.receivedQty || 0),
      pendingQty: Number(it.pendingQty || it.orderedQty || 0),
      rate: Number(it.rate || 0),
      amount: Number(it.amount || 0),
    })),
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
    indrafts,
    nextIndraftNo,
    pendingOrders,
    parties: formattedParties,
    preparedBy,
  };
};

export const createPurchaseIndraftRepo = async (userId, payload) => {
  await ensurePurchaseIndraftTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "indraftNo" FROM "PurchaseIndraft" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.indraftNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const indraftNo =
    String(payload.indraftNo || "").trim() || `PFID/${fy}/${maxSeq + 1}`;
  const indraftDate = String(payload.indraftDate || "").trim();
  const partyChallanNo = String(payload.partyChallanNo || "").trim();
  const partyId = String(payload.partyId || "").trim();
  const partyName = String(payload.partyName || "").trim();
  const partyMobile = String(payload.partyMobile || "").trim();
  const partyAddress = String(payload.partyAddress || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();

  const orderIds = Array.isArray(payload.orderIds) ? payload.orderIds : [];
  const orderNos = Array.isArray(payload.orderNos) ? payload.orderNos : [];
  const items = Array.isArray(payload.items) ? payload.items : [];
  const barcodes = Array.isArray(payload.barcodes) ? payload.barcodes : [];

  const salesQty = items.reduce((s, i) => s + Number(i.receivableQty || 0), 0);
  const receivedQty = items.reduce((s, i) => s + Number(i.receivedQty || 0), 0);
  const totalAmount = Number(
    items.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2)
  );
  const status =
    receivedQty <= 0
      ? "Pending"
      : receivedQty >= salesQty && salesQty > 0
      ? "Completed"
      : "Partial";

  await prisma.$executeRawUnsafe(
    `INSERT INTO "PurchaseIndraft" (
      "id", "userId", "indraftNo", "indraftDate", "partyChallanNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "orderIdsJson", "orderNosJson",
      "salesQty", "receivedQty", "totalAmount", "status",
      "preparedBy", "remarks", "itemsJson", "barcodesJson"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11, $12,
      $13, $14, $15, $16,
      $17, $18, $19, $20
    )`,
    id,
    userId,
    indraftNo,
    indraftDate,
    partyChallanNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGst,
    JSON.stringify(orderIds),
    JSON.stringify(orderNos),
    salesQty,
    receivedQty,
    totalAmount,
    status,
    preparedBy,
    remarks,
    JSON.stringify(items),
    JSON.stringify(barcodes)
  );

  const created = await safeQuery(
    `SELECT * FROM "PurchaseIndraft" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, indraftNo };
};

export const updatePurchaseIndraftRepo = async (userId, id, payload) => {
  await ensurePurchaseIndraftTable();

  const orderIds = Array.isArray(payload.orderIds) ? payload.orderIds : [];
  const orderNos = Array.isArray(payload.orderNos) ? payload.orderNos : [];
  const items = Array.isArray(payload.items) ? payload.items : [];
  const barcodes = Array.isArray(payload.barcodes) ? payload.barcodes : [];

  const salesQty = items.reduce((s, i) => s + Number(i.receivableQty || 0), 0);
  const receivedQty = items.reduce((s, i) => s + Number(i.receivedQty || 0), 0);
  const totalAmount = Number(
    items.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2)
  );
  const status =
    receivedQty <= 0
      ? "Pending"
      : receivedQty >= salesQty && salesQty > 0
      ? "Completed"
      : "Partial";

  await prisma.$executeRawUnsafe(
    `UPDATE "PurchaseIndraft" SET
      "indraftDate" = $3,
      "partyChallanNo" = $4,
      "partyId" = $5,
      "partyName" = $6,
      "partyMobile" = $7,
      "partyAddress" = $8,
      "partyGst" = $9,
      "orderIdsJson" = $10,
      "orderNosJson" = $11,
      "salesQty" = $12,
      "receivedQty" = $13,
      "totalAmount" = $14,
      "status" = $15,
      "preparedBy" = $16,
      "remarks" = $17,
      "itemsJson" = $18,
      "barcodesJson" = $19,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.indraftDate || "").trim(),
    String(payload.partyChallanNo || "").trim(),
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    String(payload.partyAddress || "").trim(),
    String(payload.partyGst || "").trim(),
    JSON.stringify(orderIds),
    JSON.stringify(orderNos),
    salesQty,
    receivedQty,
    totalAmount,
    status,
    String(payload.preparedBy || "").trim(),
    String(payload.remarks || "").trim(),
    JSON.stringify(items),
    JSON.stringify(barcodes)
  );

  const updated = await safeQuery(
    `SELECT * FROM "PurchaseIndraft" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deletePurchaseIndraftRepo = async (userId, id) => {
  await ensurePurchaseIndraftTable();
  await prisma.$executeRawUnsafe(
    `DELETE FROM "PurchaseIndraft" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id, deleted: true };
};
