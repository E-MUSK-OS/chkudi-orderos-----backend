import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePreJobWorkReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreJobWorkReturn" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "pjwrNo" TEXT NOT NULL,
      "returnDate" TEXT NOT NULL,
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "partyChallanNo" TEXT NOT NULL DEFAULT '',
      "partyGatePassNo" TEXT NOT NULL DEFAULT '',
      "pjwoNos" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalShortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "additionalExpenseTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "expensesJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_pre_job_work_return_user_id"
    ON "PreJobWorkReturn" ("userId");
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
    pjwrNo: row.pjwrNo,
    returnDate: row.returnDate,
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    partyChallanNo: row.partyChallanNo || "",
    partyGatePassNo: row.partyGatePassNo || "",
    pjwoNos: row.pjwoNos || "",
    preparedBy: row.preparedBy || "",
    checkedBy: row.checkedBy || "",
    remarks: row.remarks || "",
    status: row.status || "Pending",
    totalReturnQty: Number(row.totalReturnQty || 0),
    totalShortQty: Number(row.totalShortQty || 0),
    totalAmount: Number(row.totalAmount || 0),
    additionalExpenseTotal: Number(row.additionalExpenseTotal || 0),
    items: parseJsonArray(row.itemsJson),
    expenses: parseJsonArray(row.expensesJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getPreJobWorkReturnsRepo = async (userId) => {
  await ensurePreJobWorkReturnTable();

  const rows = await safeQuery(
    `SELECT * FROM "PreJobWorkReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );

  const returns = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const r of returns) {
    const match = String(r.pjwrNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextPjwrNo = `PJWR/${fy}/${maxSeq + 1}`;

  let orders = [];
  const rawOrders = await safeQuery(
    `SELECT "id", "orderNo", "orderDate", "partyId", "partyName", "totalOrderQty", "totalReturnQty", "itemsJson", "status"
     FROM "PreJobWorkOrder"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );
  orders = (rawOrders || []).map((o) => ({
    id: o.id,
    orderNo: o.orderNo,
    orderDate: o.orderDate,
    partyId: o.partyId || "",
    partyName: o.partyName || "",
    totalOrderQty: Number(o.totalOrderQty || 0),
    totalReturnQty: Number(o.totalReturnQty || 0),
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
    returns,
    nextPjwrNo,
    orders,
    parties,
    preparedBy,
  };
};

async function syncOrderReturnTotals(userId, pjwoNosCsv) {
  const orderNos = String(pjwoNosCsv || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (orderNos.length === 0) return;

  const allReturns = await safeQuery(
    `SELECT "itemsJson" FROM "PreJobWorkReturn" WHERE "userId" = $1`,
    [userId]
  );

  const qtyByOrder = new Map();
  for (const r of allReturns || []) {
    const items = parseJsonArray(r.itemsJson);
    for (const it of items) {
      const ono = String(it.pjwoNo || "").trim();
      if (!ono) continue;
      const cur = qtyByOrder.get(ono) || { ret: 0, sht: 0 };
      cur.ret += Number(it.returnQty || 0);
      cur.sht += Number(it.shortQty || 0);
      qtyByOrder.set(ono, cur);
    }
  }

  for (const ono of orderNos) {
    const agg = qtyByOrder.get(ono) || { ret: 0, sht: 0 };
    await prisma.$executeRawUnsafe(
      `UPDATE "PreJobWorkOrder"
       SET "totalReturnQty" = $3,
           "totalShortQty" = $4,
           "status" = CASE
             WHEN $3 >= "totalOrderQty" AND "totalOrderQty" > 0 THEN 'Complete'
             WHEN $3 > 0 THEN 'Partial'
             ELSE 'Pending'
           END,
           "updatedAt" = CURRENT_TIMESTAMP
       WHERE "userId" = $1 AND "orderNo" = $2`,
      userId,
      ono,
      agg.ret,
      agg.sht
    );
  }
}

export const createPreJobWorkReturnRepo = async (userId, payload) => {
  await ensurePreJobWorkReturnTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "pjwrNo" FROM "PreJobWorkReturn" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.pjwrNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const pjwrNo =
    String(payload.pjwrNo || "").trim() || `PJWR/${fy}/${maxSeq + 1}`;
  const returnDate = String(payload.returnDate || "").trim();
  const partyId = String(payload.partyId || "").trim();
  const partyName = String(payload.partyName || "").trim();
  const partyMobile = String(payload.partyMobile || "").trim();
  const partyAddress = String(payload.partyAddress || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const partyChallanNo = String(payload.partyChallanNo || "").trim();
  const partyGatePassNo = String(payload.partyGatePassNo || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const checkedBy = String(payload.checkedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || "Pending").trim() || "Pending";

  const items = Array.isArray(payload.items) ? payload.items : [];
  const expenses = Array.isArray(payload.expenses) ? payload.expenses : [];

  const pjwoNos = Array.from(
    new Set(items.map((i) => String(i.pjwoNo || "").trim()).filter(Boolean))
  ).join(", ");

  const totalReturnQty = items.reduce(
    (s, r) => s + Number(r.returnQty || 0),
    0
  );
  const totalShortQty = items.reduce((s, r) => s + Number(r.shortQty || 0), 0);
  const additionalExpenseTotal = expenses.reduce(
    (s, e) => s + Number(e.amount || 0),
    0
  );
  const totalAmount =
    items.reduce((s, r) => s + Number(r.amount || 0), 0) +
    additionalExpenseTotal;

  await prisma.$executeRawUnsafe(
    `INSERT INTO "PreJobWorkReturn" (
      "id", "userId", "pjwrNo", "returnDate",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "partyChallanNo", "partyGatePassNo", "pjwoNos",
      "preparedBy", "checkedBy", "remarks", "status",
      "totalReturnQty", "totalShortQty", "totalAmount", "additionalExpenseTotal",
      "itemsJson", "expensesJson"
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, $8, $9,
      $10, $11, $12,
      $13, $14, $15, $16,
      $17, $18, $19, $20,
      $21, $22
    )`,
    id,
    userId,
    pjwrNo,
    returnDate,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGst,
    partyChallanNo,
    partyGatePassNo,
    pjwoNos,
    preparedBy,
    checkedBy,
    remarks,
    status,
    totalReturnQty,
    totalShortQty,
    totalAmount,
    additionalExpenseTotal,
    JSON.stringify(items),
    JSON.stringify(expenses)
  );

  await syncOrderReturnTotals(userId, pjwoNos);

  const created = await safeQuery(
    `SELECT * FROM "PreJobWorkReturn" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, pjwrNo };
};

export const updatePreJobWorkReturnRepo = async (userId, id, payload) => {
  await ensurePreJobWorkReturnTable();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const expenses = Array.isArray(payload.expenses) ? payload.expenses : [];

  const pjwoNos = Array.from(
    new Set(items.map((i) => String(i.pjwoNo || "").trim()).filter(Boolean))
  ).join(", ");

  const totalReturnQty = items.reduce(
    (s, r) => s + Number(r.returnQty || 0),
    0
  );
  const totalShortQty = items.reduce((s, r) => s + Number(r.shortQty || 0), 0);
  const additionalExpenseTotal = expenses.reduce(
    (s, e) => s + Number(e.amount || 0),
    0
  );
  const totalAmount =
    items.reduce((s, r) => s + Number(r.amount || 0), 0) +
    additionalExpenseTotal;

  await prisma.$executeRawUnsafe(
    `UPDATE "PreJobWorkReturn" SET
      "returnDate" = $3,
      "partyId" = $4,
      "partyName" = $5,
      "partyMobile" = $6,
      "partyAddress" = $7,
      "partyGst" = $8,
      "partyChallanNo" = $9,
      "partyGatePassNo" = $10,
      "pjwoNos" = $11,
      "preparedBy" = $12,
      "checkedBy" = $13,
      "remarks" = $14,
      "status" = $15,
      "totalReturnQty" = $16,
      "totalShortQty" = $17,
      "totalAmount" = $18,
      "additionalExpenseTotal" = $19,
      "itemsJson" = $20,
      "expensesJson" = $21,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.returnDate || "").trim(),
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    String(payload.partyAddress || "").trim(),
    String(payload.partyGst || "").trim(),
    String(payload.partyChallanNo || "").trim(),
    String(payload.partyGatePassNo || "").trim(),
    pjwoNos,
    String(payload.preparedBy || "").trim(),
    String(payload.checkedBy || "").trim(),
    String(payload.remarks || "").trim(),
    String(payload.status || "Pending").trim() || "Pending",
    totalReturnQty,
    totalShortQty,
    totalAmount,
    additionalExpenseTotal,
    JSON.stringify(items),
    JSON.stringify(expenses)
  );

  await syncOrderReturnTotals(userId, pjwoNos);

  const updated = await safeQuery(
    `SELECT * FROM "PreJobWorkReturn" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deletePreJobWorkReturnRepo = async (userId, id) => {
  await ensurePreJobWorkReturnTable();
  const existing = await safeQuery(
    `SELECT "pjwoNos" FROM "PreJobWorkReturn" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  await prisma.$executeRawUnsafe(
    `DELETE FROM "PreJobWorkReturn" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (existing && existing[0]?.pjwoNos) {
    await syncOrderReturnTotals(userId, existing[0].pjwoNos);
  }
  return { id, deleted: true };
};
