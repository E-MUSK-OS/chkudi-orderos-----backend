import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";
import { ensureOutSideJobWorkOrderTable } from "./outSideJobWorkOrder.repository.js";

let tableEnsured = false;

export async function ensureOutSideJobWorkChallanTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "OutSideJobWorkChallan" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "challanNo" TEXT NOT NULL,
      "challanDate" TEXT NOT NULL,
      "partyChallanNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "totalQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_outside_jw_challan_user_id"
    ON "OutSideJobWorkChallan" ("userId");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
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
    challanNo: row.challanNo,
    challanDate: row.challanDate,
    partyChallanNo: row.partyChallanNo || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    preparedBy: row.preparedBy || "",
    remarks: row.remarks || "",
    status: row.status || "Pending",
    totalQty: Number(row.totalQty || 0),
    items: parseJsonArray(row.itemsJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getOutSideJobWorkChallansRepo = async (userId) => {
  await Promise.all([
    ensureOutSideJobWorkChallanTable(),
    ensureOutSideJobWorkOrderTable(),
  ]);

  const rows = await safeQuery(
    `SELECT * FROM "OutSideJobWorkChallan" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );
  const challans = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const ch of challans) {
    const match = String(ch.challanNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextChallanNo = `JWC/${fy}/${maxSeq + 1}`;

  const rawOrders = await safeQuery(
    `SELECT "id", "orderNo", "orderDate", "lotNo", "productSku", "partyId", "partyName", "orderQty", "receivedQty", "pendingQty", "status", "itemsJson"
     FROM "OutSideJobWorkOrder"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );
  const pendingOrders = (rawOrders || []).map((o) => ({
    id: o.id,
    orderNo: o.orderNo || "",
    orderDate: o.orderDate || "",
    lotNo: o.lotNo || "",
    productSku: o.productSku || "",
    partyId: o.partyId || "",
    partyName: o.partyName || "",
    orderQty: Number(o.orderQty || 0),
    receivedQty: Number(o.receivedQty || 0),
    pendingQty: Number(o.pendingQty ?? Math.max(0, Number(o.orderQty || 0) - Number(o.receivedQty || 0))),
    status: o.status || "Pending",
    items: parseJsonArray(o.itemsJson),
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
    parties = [];
  }

  let preparedByList = [];
  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    preparedByList = (users || []).map((u) => ({
      id: u.id,
      name: u.name || "",
    }));
  } catch {
    preparedByList = [];
  }

  return {
    challans,
    nextChallanNo,
    pendingOrders,
    parties: (parties || []).map((p) => ({
      id: p.id,
      name: p.partyName || "",
      mobile: p.phone || "",
      gst: p.gstin || "",
      address: [p.addressLine1, p.addressLine2, p.city, p.state]
        .filter(Boolean)
        .join(", "),
    })),
    preparedBy: preparedByList,
  };
};

export const getOutSideJobWorkChallanByIdRepo = async (userId, id) => {
  await ensureOutSideJobWorkChallanTable();
  const rows = await safeQuery(
    `SELECT * FROM "OutSideJobWorkChallan" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    [id, userId]
  );
  if (!rows.length) return null;
  return mapRow(rows[0]);
};

export const createOutSideJobWorkChallanRepo = async (userId, payload) => {
  await ensureOutSideJobWorkChallanTable();

  const existing = await safeQuery(
    `SELECT "challanNo" FROM "OutSideJobWorkChallan" WHERE "userId" = $1`,
    [userId]
  );
  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const r of existing) {
    const match = String(r.challanNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const challanNo =
    String(payload.challanNo || "").trim() || `JWC/${fy}/${maxSeq + 1}`;
  const id = randomUUID();
  const items = Array.isArray(payload.items) ? payload.items : [];
  const totalQty = items.reduce((s, it) => s + Number(it?.qty || 0), 0);

  await prisma.$executeRawUnsafe(
    `INSERT INTO "OutSideJobWorkChallan" (
      "id", "userId", "challanNo", "challanDate", "partyChallanNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "preparedBy", "remarks", "status", "totalQty", "itemsJson",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    challanNo,
    String(payload.challanDate || ""),
    String(payload.partyChallanNo || ""),
    String(payload.partyId || ""),
    String(payload.partyName || ""),
    String(payload.partyMobile || ""),
    String(payload.partyAddress || ""),
    String(payload.partyGst || ""),
    String(payload.preparedBy || ""),
    String(payload.remarks || ""),
    String(payload.status || "Pending"),
    Number(payload.totalQty ?? totalQty),
    JSON.stringify(items)
  );

  return getOutSideJobWorkChallanByIdRepo(userId, id);
};

export const updateOutSideJobWorkChallanRepo = async (userId, id, payload) => {
  await ensureOutSideJobWorkChallanTable();
  const existing = await getOutSideJobWorkChallanByIdRepo(userId, id);
  if (!existing) return null;

  const items = Array.isArray(payload.items) ? payload.items : existing.items;
  const totalQty = items.reduce((s, it) => s + Number(it?.qty || 0), 0);

  await prisma.$executeRawUnsafe(
    `UPDATE "OutSideJobWorkChallan" SET
      "challanDate" = $1,
      "partyChallanNo" = $2,
      "partyId" = $3,
      "partyName" = $4,
      "partyMobile" = $5,
      "partyAddress" = $6,
      "partyGst" = $7,
      "preparedBy" = $8,
      "remarks" = $9,
      "status" = $10,
      "totalQty" = $11,
      "itemsJson" = $12,
      "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $13 AND "userId" = $14`,
    String(payload.challanDate ?? existing.challanDate),
    String(payload.partyChallanNo ?? existing.partyChallanNo),
    String(payload.partyId ?? existing.partyId),
    String(payload.partyName ?? existing.partyName),
    String(payload.partyMobile ?? existing.partyMobile),
    String(payload.partyAddress ?? existing.partyAddress),
    String(payload.partyGst ?? existing.partyGst),
    String(payload.preparedBy ?? existing.preparedBy),
    String(payload.remarks ?? existing.remarks),
    String(payload.status ?? existing.status),
    Number(payload.totalQty ?? totalQty),
    JSON.stringify(items),
    id,
    userId
  );

  return getOutSideJobWorkChallanByIdRepo(userId, id);
};

export const deleteOutSideJobWorkChallanRepo = async (userId, id) => {
  await ensureOutSideJobWorkChallanTable();
  const existing = await getOutSideJobWorkChallanByIdRepo(userId, id);
  if (!existing) return null;
  await prisma.$executeRawUnsafe(
    `DELETE FROM "OutSideJobWorkChallan" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return existing;
};
