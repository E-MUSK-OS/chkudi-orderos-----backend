import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureMillProcessOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MillProcessOrder" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "millProcess" TEXT NOT NULL DEFAULT 'Dyeing',
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "consumptionDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalRequiredQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "orderStns" TEXT NOT NULL DEFAULT '',
      "consumeStns" TEXT NOT NULL DEFAULT '',
      "orderStatus" TEXT NOT NULL DEFAULT 'Open',
      "stnStatus" TEXT NOT NULL DEFAULT 'Pending',
      "expRequiredDate" TIMESTAMP(3),
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MillProcessOrder_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "MillProcessOrder_userId_idx" ON "MillProcessOrder" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "orderNo", "orderDate", "millProcess",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
  "items", "consumptionDetails",
  "totalRequiredQty", "orderQty", "stnQty", "returnQty", "shortQty", "pendingQty",
  "orderStns", "consumeStns", "orderStatus", "stnStatus",
  "expRequiredDate", "remarks", "preparedBy",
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
  const prefix = `MPO/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "orderNo" FROM "MillProcessOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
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

export async function getMillProcessOrdersRepo(userId) {
  await ensureMillProcessOrderTable();
  const [records, parties, users, nextOrderNo, rawMaterials, rawStns] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "MillProcessOrder" WHERE "userId" = $1 ORDER BY "orderDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "partyName", COALESCE("phone", '') AS "mobile",
              COALESCE("gstin", '') AS "gst",
              CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address"
       FROM "Party"
       WHERE "userId" = $1 AND "isActive" = true
       ORDER BY "partyName" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    ),
    computeNextOrderNo(userId),
    prisma.material
      .findMany({
        where: { userId, isActive: true },
        select: {
          id: true,
          materialName: true,
          masterSku: true,
          sku: true,
          unit: true,
          colors: true,
          width: true,
          gsm: true,
          openingStock: true,
          variants: {
            where: { isActive: true },
            select: {
              id: true,
              variantSku: true,
              attributes: {
                select: {
                  attributeValue: true,
                  materialAttribute: { select: { attributeName: true } },
                },
              },
            },
          },
        },
        orderBy: { materialName: "asc" },
      })
      .catch(() => []),
    safeQuery(
      `SELECT "id", COALESCE("stnOrderNo", '') AS "stnNo", COALESCE("lotNo", '') AS "lotNo"
       FROM "StockTransferOrder"
       WHERE "userId" = $1 AND COALESCE("stnOrderNo", '') <> ''
       ORDER BY "createdAt" DESC
       LIMIT 300`,
      userId
    ),
  ]);

  const preparedBy = cleanText(
    users[0]?.fullName || users[0]?.username || users[0]?.email
  );

  const materials = [];
  for (const m of Array.isArray(rawMaterials) ? rawMaterials : []) {
    const baseName = cleanText(m.materialName || m.masterSku || m.sku);
    const defaultColor = Array.isArray(m.colors) && m.colors.length > 0 ? cleanText(m.colors[0]) : "";
    const unit = cleanText(m.unit) || "Kg";
    const stock = Number(m.openingStock || 0);
    const width = String(m.width ?? 0);
    const gsm = String(m.gsm ?? 0);

    if (Array.isArray(m.variants) && m.variants.length > 0) {
      for (const v of m.variants) {
        const colorAttr = (v.attributes || []).find((a) =>
          String(a?.materialAttribute?.attributeName || "").toLowerCase().includes("color")
        );
        const variantSku = cleanText(v.variantSku);
        const color = cleanText(colorAttr?.attributeValue) || defaultColor;
        const label = variantSku || (color ? `${baseName}-${color}` : baseName);
        if (!label) continue;
        materials.push({
          id: v.id,
          label,
          materialName: baseName,
          color,
          unit,
          realStock: stock,
          availableStock: stock,
          width,
          gsm,
        });
      }
    } else if (baseName) {
      materials.push({
        id: m.id,
        label: defaultColor ? `${baseName}-${defaultColor}` : baseName,
        materialName: baseName,
        color: defaultColor,
        unit,
        realStock: stock,
        availableStock: stock,
        width,
        gsm,
      });
    }
  }

  const stns = (Array.isArray(rawStns) ? rawStns : [])
    .filter((s) => cleanText(s.stnNo))
    .map((s) => ({
      id: s.id,
      stnNo: cleanText(s.stnNo),
      lotNo: cleanText(s.lotNo),
    }));

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      totalRequiredQty: Number(r.totalRequiredQty || 0),
      orderQty: Number(r.orderQty || 0),
      stnQty: Number(r.stnQty || 0),
      returnQty: Number(r.returnQty || 0),
      shortQty: Number(r.shortQty || 0),
      pendingQty: Number(r.pendingQty || 0),
    })),
    parties,
    materials,
    stns,
    preparedBy,
    nextOrderNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const requiredQty = safeNumber(it?.requiredQty);
    const shrinkPercent = safeNumber(it?.shrinkPercent);
    const orderQty =
      it?.orderQty !== undefined && it?.orderQty !== null && it?.orderQty !== ""
        ? safeNumber(it.orderQty)
        : Number((requiredQty * (1 + shrinkPercent / 100)).toFixed(2));
    return {
      id: cleanText(it?.id) || `mpo-item-${idx}-${Date.now()}`,
      designMaterial: cleanText(it?.designMaterial),
      color: cleanText(it?.color),
      stnNo: cleanText(it?.stnNo),
      lotNo: cleanText(it?.lotNo),
      realStock: safeNumber(it?.realStock),
      availableStock: safeNumber(it?.availableStock),
      requiredQty,
      shrinkPercent,
      orderQty,
      unit: cleanText(it?.unit) || "MTR",
    };
  });

  const consumptionDetails = (
    Array.isArray(payload.consumptionDetails) ? payload.consumptionDetails : []
  ).map((c, idx) => ({
    id: cleanText(c?.id) || `mpo-cons-${idx}-${Date.now()}`,
    designMaterial: cleanText(c?.designMaterial),
    materialName: cleanText(c?.materialName),
    color: cleanText(c?.color),
    consumptionRate: safeNumber(c?.consumptionRate),
    width: cleanText(c?.width),
    gsm: cleanText(c?.gsm),
    partyAvailableStock: safeNumber(c?.partyAvailableStock),
    realStock: safeNumber(c?.realStock),
    availableStock: safeNumber(c?.availableStock),
  }));

  const totalRequiredQty = Number(
    items.reduce((s, it) => s + it.requiredQty, 0).toFixed(2)
  );
  const orderQty = Number(items.reduce((s, it) => s + it.orderQty, 0).toFixed(2));
  const stnQty = safeNumber(payload.stnQty) || orderQty;
  const returnQty = safeNumber(payload.returnQty);
  const shortQty = safeNumber(payload.shortQty);
  const pendingQty = Number(Math.max(0, orderQty - returnQty - shortQty).toFixed(2));

  const orderStns = Array.from(
    new Set(items.map((it) => it.stnNo).filter(Boolean))
  ).join(",");
  const consumeStns = cleanText(payload.consumeStns) || orderStns;

  return {
    orderDate: parseDate(payload.orderDate) || new Date(),
    millProcess: cleanText(payload.millProcess) || "Dyeing",
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    partyGst: cleanText(payload.partyGst),
    items,
    consumptionDetails,
    totalRequiredQty,
    orderQty,
    stnQty,
    returnQty,
    shortQty,
    pendingQty,
    orderStns,
    consumeStns,
    orderStatus: cleanText(payload.orderStatus) || "Open",
    stnStatus: cleanText(payload.stnStatus) || "Pending",
    expRequiredDate: parseDate(payload.expRequiredDate),
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
  };
}

export async function createMillProcessOrderRepo(userId, payload = {}) {
  await ensureMillProcessOrderTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length || data.orderQty <= 0) {
    const err = new Error("Add at least one item with Order Qty > 0.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const orderNo = cleanText(payload.orderNo) || (await computeNextOrderNo(userId));
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "MillProcessOrder" (
      "id", "userId", "orderNo", "orderDate", "millProcess",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "items", "consumptionDetails",
      "totalRequiredQty", "orderQty", "stnQty", "returnQty", "shortQty", "pendingQty",
      "orderStns", "consumeStns", "orderStatus", "stnStatus",
      "expRequiredDate", "remarks", "preparedBy",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,$5,
      $6,$7,$8,$9,$10,
      $11::jsonb,$12::jsonb,
      $13,$14,$15,$16,$17,$18,
      $19,$20,$21,$22,
      $23,$24,$25,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    orderNo,
    data.orderDate,
    data.millProcess,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    JSON.stringify(data.items),
    JSON.stringify(data.consumptionDetails),
    data.totalRequiredQty,
    data.orderQty,
    data.stnQty,
    data.returnQty,
    data.shortQty,
    data.pendingQty,
    data.orderStns,
    data.consumeStns,
    data.orderStatus,
    data.stnStatus,
    data.expRequiredDate,
    data.remarks,
    data.preparedBy
  );
  return inserted[0];
}

export async function updateMillProcessOrderRepo(userId, id, payload = {}) {
  await ensureMillProcessOrderTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "MillProcessOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Order not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "MillProcessOrder"
     SET "orderDate"=$3, "millProcess"=$4,
         "partyId"=$5, "partyName"=$6, "partyMobile"=$7, "partyAddress"=$8, "partyGst"=$9,
         "items"=$10::jsonb, "consumptionDetails"=$11::jsonb,
         "totalRequiredQty"=$12, "orderQty"=$13, "stnQty"=$14, "returnQty"=$15, "shortQty"=$16, "pendingQty"=$17,
         "orderStns"=$18, "consumeStns"=$19, "orderStatus"=$20, "stnStatus"=$21,
         "expRequiredDate"=$22, "remarks"=$23, "preparedBy"=$24,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.orderDate,
    data.millProcess,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    JSON.stringify(data.items),
    JSON.stringify(data.consumptionDetails),
    data.totalRequiredQty,
    data.orderQty,
    data.stnQty,
    data.returnQty,
    data.shortQty,
    data.pendingQty,
    data.orderStns,
    data.consumeStns,
    data.orderStatus,
    data.stnStatus,
    data.expRequiredDate,
    data.remarks,
    data.preparedBy
  );
  return updated[0];
}

export async function deleteMillProcessOrderRepo(userId, id) {
  await ensureMillProcessOrderTable();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "MillProcessOrder" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Mill Process Order not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}
