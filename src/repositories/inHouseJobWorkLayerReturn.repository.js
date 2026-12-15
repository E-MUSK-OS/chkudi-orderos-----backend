import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureInHouseJobWorkOrderTable } from "./inHouseJobWorkOrder.repository.js";

let tableEnsured = false;

export async function ensureInHouseJobWorkLayerReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "InHouseJobWorkLayerReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "returnNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "orderId" TEXT,
      "orderNo" TEXT NOT NULL DEFAULT '',
      "designSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "layers" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "materials" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalBatches" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalLayers" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalPcs" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "InHouseJobWorkLayerReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "InHouseJobWorkLayerReturn_userId_idx" ON "InHouseJobWorkLayerReturn" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "returnNo", "returnDate", "orderId", "orderNo", "designSku",
  "partyId", "partyName", "partyMobile", "partyAddress",
  "layers", "materials", "totalBatches", "totalLayers", "totalPcs",
  "remarks", "preparedBy", "checkedBy", "createdAt", "updatedAt"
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
  const prefix = `IHJWLR/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "returnNo" FROM "InHouseJobWorkLayerReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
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

export async function getInHouseJobWorkLayerReturnsRepo(userId) {
  await ensureInHouseJobWorkLayerReturnTable();
  await ensureInHouseJobWorkOrderTable().catch(() => {});

  const [records, orders, parties, users, nextReturnNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "InHouseJobWorkLayerReturn" WHERE "userId" = $1 ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "orderNo", "orderDate", "processName", "partyId", "partyName",
              "items", "consumptionDetails", "orderQty", "status"
       FROM "InHouseJobWorkOrder"
       WHERE "userId" = $1
       ORDER BY "orderDate" DESC, "createdAt" DESC`,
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
      totalBatches: Number(r.totalBatches || 0),
      totalLayers: Number(r.totalLayers || 0),
      totalPcs: Number(r.totalPcs || 0),
    })),
    orders: orders.map((o) => ({
      ...o,
      orderQty: Number(o.orderQty || 0),
    })),
    parties,
    users: userOptions,
    preparedBy,
    nextReturnNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const layers = (Array.isArray(payload.layers) ? payload.layers : []).map((l, idx) => {
    const pcsPerLayer = safeNumber(l?.pcsPerLayer);
    const layerCount = safeNumber(l?.layerCount);
    const totalPcs = Number((pcsPerLayer * layerCount).toFixed(2));
    const usedQty = safeNumber(l?.usedQty);
    const shortQty = safeNumber(l?.shortQty);
    const lengthMtr = safeNumber(l?.lengthMtr);
    const balanceRaw = l?.balanceQty;
    const balanceQty =
      balanceRaw !== undefined && balanceRaw !== null && balanceRaw !== ""
        ? Number(balanceRaw)
        : Number(Math.max(0, lengthMtr - usedQty - shortQty).toFixed(2));

    return {
      id: cleanText(l?.id) || `layer-${idx}-${Date.now()}`,
      batchNo: cleanText(l?.batchNo) || String(idx + 1),
      materialName: cleanText(l?.materialName),
      unit: cleanText(l?.unit) || "MTR",
      takaNo: cleanText(l?.takaNo),
      widthInch: safeNumber(l?.widthInch),
      lengthMtr,
      weightKg: safeNumber(l?.weightKg),
      pcsPerLayer,
      layerCount,
      totalPcs,
      usedQty,
      shortQty,
      balanceQty: Number.isFinite(balanceQty) ? Math.max(0, balanceQty) : 0,
      isPastBatch: Boolean(l?.isPastBatch),
    };
  });

  const materials = (Array.isArray(payload.materials) ? payload.materials : []).map((m, idx) => {
    const takaEntries = (Array.isArray(m?.takaEntries) ? m.takaEntries : []).map((t, tIdx) => ({
      id: cleanText(t?.id) || `taka-${idx}-${tIdx}-${Date.now()}`,
      takaNo: cleanText(t?.takaNo),
      issuedTaka: cleanText(t?.issuedTaka),
      qty: safeNumber(t?.qty),
      returnType: cleanText(t?.returnType) || "Inventory",
      basket: cleanText(t?.basket),
      rackAddress: cleanText(t?.rackAddress),
      autoQc: Boolean(t?.autoQc),
    }));
    const issuedQty = safeNumber(m?.issuedQty);
    const usedQty = safeNumber(m?.usedQty);
    const shortQty = takaEntries.length > 0
      ? Number(takaEntries.filter((t) => t.returnType === "Short").reduce((s, t) => s + t.qty, 0).toFixed(2))
      : safeNumber(m?.shortQty);
    const returnQty = takaEntries.length > 0
      ? Number(takaEntries.filter((t) => t.returnType !== "Short").reduce((s, t) => s + t.qty, 0).toFixed(2))
      : safeNumber(m?.returnQty);
    const balanceQty = Number(Math.max(0, issuedQty - usedQty - shortQty - returnQty).toFixed(2));
    return {
      id: cleanText(m?.id) || `mat-${idx}-${Date.now()}`,
      materialName: cleanText(m?.materialName),
      unit: cleanText(m?.unit) || "MTR",
      issuedQty,
      usedQty,
      shortQty,
      returnQty,
      stdConsumptionPerPcs: safeNumber(m?.stdConsumptionPerPcs),
      actualConsumptionPerPcs: safeNumber(m?.actualConsumptionPerPcs),
      balanceQty,
      remarks: cleanText(m?.remarks),
      takaEntries,
    };
  });

  const batchSet = new Set(layers.map((l) => l.batchNo || l.id));
  const totalBatches = layers.length > 0 ? batchSet.size : 0;
  const totalLayers = Number(layers.reduce((s, l) => s + l.layerCount, 0).toFixed(2));
  const totalPcs = Number(layers.reduce((s, l) => s + l.totalPcs, 0).toFixed(2));

  return {
    returnDate: parseDate(payload.returnDate) || new Date(),
    orderId: cleanText(payload.orderId) || null,
    orderNo: cleanText(payload.orderNo),
    designSku: cleanText(payload.designSku),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    layers,
    materials,
    totalBatches,
    totalLayers,
    totalPcs,
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
    checkedBy: cleanText(payload.checkedBy),
  };
}

export async function createInHouseJobWorkLayerReturnRepo(userId, payload = {}) {
  await ensureInHouseJobWorkLayerReturnTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const returnNo = cleanText(payload.returnNo) || (await computeNextReturnNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "InHouseJobWorkLayerReturn" (
      "id", "userId", "returnNo", "returnDate", "orderId", "orderNo", "designSku",
      "partyId", "partyName", "partyMobile", "partyAddress",
      "layers", "materials", "totalBatches", "totalLayers", "totalPcs",
      "remarks", "preparedBy", "checkedBy", "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9,$10,$11,
      $12::jsonb,$13::jsonb,$14,$15,$16,
      $17,$18,$19,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    returnNo,
    data.returnDate,
    data.orderId,
    data.orderNo,
    data.designSku,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.layers),
    JSON.stringify(data.materials),
    data.totalBatches,
    data.totalLayers,
    data.totalPcs,
    data.remarks,
    data.preparedBy,
    data.checkedBy
  );
  return inserted[0];
}

export async function updateInHouseJobWorkLayerReturnRepo(userId, id, payload = {}) {
  await ensureInHouseJobWorkLayerReturnTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "InHouseJobWorkLayerReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Layer & Material Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "InHouseJobWorkLayerReturn"
     SET "returnDate"=$3, "orderId"=$4, "orderNo"=$5, "designSku"=$6,
         "partyId"=$7, "partyName"=$8, "partyMobile"=$9, "partyAddress"=$10,
         "layers"=$11::jsonb, "materials"=$12::jsonb,
         "totalBatches"=$13, "totalLayers"=$14, "totalPcs"=$15,
         "remarks"=$16, "preparedBy"=$17, "checkedBy"=$18,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.returnDate,
    data.orderId,
    data.orderNo,
    data.designSku,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    JSON.stringify(data.layers),
    JSON.stringify(data.materials),
    data.totalBatches,
    data.totalLayers,
    data.totalPcs,
    data.remarks,
    data.preparedBy,
    data.checkedBy
  );
  return updated[0];
}

export async function deleteInHouseJobWorkLayerReturnRepo(userId, id) {
  await ensureInHouseJobWorkLayerReturnTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "InHouseJobWorkLayerReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Layer & Material Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
