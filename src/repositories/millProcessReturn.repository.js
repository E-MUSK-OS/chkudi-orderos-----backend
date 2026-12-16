import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureMillProcessOrderTable } from "./millProcessOrder.repository.js";

let tableEnsured = false;

export async function ensureMillProcessReturnTable() {
  if (tableEnsured) return;
  await ensureMillProcessOrderTable();
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MillProcessReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "mprNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "partyChallanNo" TEXT NOT NULL DEFAULT '',
      "partyGatePassNo" TEXT NOT NULL DEFAULT '',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "additionalExpenses" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "consumeQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "avgShortPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "avgRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "additionalExpenseTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "mpoNos" TEXT NOT NULL DEFAULT '',
      "stnNos" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MillProcessReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "MillProcessReturn_userId_idx" ON "MillProcessReturn" ("userId")`
  );
  tableEnsured = true;
}

const COLS = `
  "id", "userId", "mprNo", "returnDate",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
  "partyChallanNo", "partyGatePassNo",
  "items", "additionalExpenses",
  "returnQty", "consumeQty", "shortQty", "avgShortPercent", "avgRate", "additionalExpenseTotal",
  "mpoNos", "stnNos",
  "remarks", "checkedBy", "preparedBy", "status",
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

async function computeNextMprNo(userId) {
  const now = new Date();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? y : y - 1;
  const prefix = `MPR/${startYear}-${startYear + 1}/`;
  const rows = await safeQuery(
    `SELECT "mprNo" FROM "MillProcessReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 200`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows) {
    const val = String(r.mprNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function syncLinkedOrders(userId, orderNos = []) {
  const uniqueOrderNos = Array.from(
    new Set(orderNos.map((o) => cleanText(o)).filter(Boolean))
  );
  if (!uniqueOrderNos.length) return;

  const allReturns = await safeQuery(
    `SELECT "items" FROM "MillProcessReturn" WHERE "userId" = $1`,
    userId
  );

  for (const orderNo of uniqueOrderNos) {
    const orderRows = await safeQuery(
      `SELECT "id", "orderQty" FROM "MillProcessOrder" WHERE "userId" = $1 AND "orderNo" = $2 LIMIT 1`,
      userId,
      orderNo
    );
    if (!orderRows.length) continue;

    let totalRet = 0;
    let totalShort = 0;
    for (const ret of allReturns) {
      const items = Array.isArray(ret.items) ? ret.items : [];
      for (const it of items) {
        if (cleanText(it?.mpoNo) === orderNo) {
          const rQty = safeNumber(it?.retQty);
          const cQty = safeNumber(it?.conQty);
          totalRet += rQty;
          if (cQty > rQty) totalShort += cQty - rQty;
        }
      }
    }

    const orderQty = safeNumber(orderRows[0].orderQty);
    const pendingQty = Number(Math.max(0, orderQty - totalRet - totalShort).toFixed(2));
    const orderStatus = pendingQty <= 0 && orderQty > 0 ? "Complete" : "Pending";

    await prisma.$executeRawUnsafe(
      `UPDATE "MillProcessOrder"
       SET "returnQty" = $3, "shortQty" = $4, "pendingQty" = $5, "orderStatus" = $6, "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $1 AND "userId" = $2`,
      orderRows[0].id,
      userId,
      Number(totalRet.toFixed(2)),
      Number(totalShort.toFixed(2)),
      pendingQty,
      orderStatus
    );
  }
}

export async function getMillProcessReturnsRepo(userId) {
  await ensureMillProcessReturnTable();
  const [records, parties, orders, users, nextMprNo, rawMaterials, rawInvoices] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${COLS} FROM "MillProcessReturn" WHERE "userId" = $1 ORDER BY "returnDate" DESC, "createdAt" DESC`,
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
      `SELECT "id", "orderNo", "millProcess", "partyId", "partyName", "orderQty", "returnQty", "shortQty", "pendingQty", "orderStns", "items", "consumptionDetails"
       FROM "MillProcessOrder"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" WHERE "isActive" = true ORDER BY "fullName" ASC LIMIT 200`
    ),
    computeNextMprNo(userId),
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
      `SELECT "id", COALESCE("invoiceNo", '') AS "invoiceNo", COALESCE("partyName", '') AS "partyName", COALESCE("mprNo", '') AS "mprNo", COALESCE("returnId", '') AS "returnId"
       FROM "MillProcessInvoice"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
  ]);

  const currentUser = users.find((u) => u.id === userId) || null;
  const preparedBy = cleanText(
    currentUser?.fullName || currentUser?.username || currentUser?.email
  );

  const materials = [];
  for (const m of Array.isArray(rawMaterials) ? rawMaterials : []) {
    const baseName = cleanText(m.materialName || m.masterSku || m.sku);
    const defaultColor =
      Array.isArray(m.colors) && m.colors.length > 0 ? cleanText(m.colors[0]) : "";
    const unit = cleanText(m.unit) || "Mtr";

    if (Array.isArray(m.variants) && m.variants.length > 0) {
      for (const v of m.variants) {
        const colorAttr = (v.attributes || []).find((a) =>
          String(a?.materialAttribute?.attributeName || "")
            .toLowerCase()
            .includes("color")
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
        });
      }
    } else if (baseName) {
      materials.push({
        id: m.id,
        label: defaultColor ? `${baseName}-${defaultColor}` : baseName,
        materialName: baseName,
        color: defaultColor,
        unit,
      });
    }
  }

  return {
    records: (Array.isArray(records) ? records : []).map((r) => ({
      ...r,
      returnQty: Number(r.returnQty || 0),
      consumeQty: Number(r.consumeQty || 0),
      shortQty: Number(r.shortQty || 0),
      avgShortPercent: Number(r.avgShortPercent || 0),
      avgRate: Number(r.avgRate || 0),
      additionalExpenseTotal: Number(r.additionalExpenseTotal || 0),
      invoices: (Array.isArray(rawInvoices) ? rawInvoices : [])
        .filter(
          (inv) =>
            (inv.returnId && inv.returnId === r.id) ||
            (inv.mprNo && inv.mprNo === r.mprNo)
        )
        .map((inv) => ({
          id: inv.id,
          invoiceNo: cleanText(inv.invoiceNo),
          partyName: cleanText(inv.partyName) || r.partyName,
        })),
    })),
    parties,
    materials,
    orders: (Array.isArray(orders) ? orders : []).map((o) => ({
      ...o,
      orderQty: Number(o.orderQty || 0),
      returnQty: Number(o.returnQty || 0),
      shortQty: Number(o.shortQty || 0),
      pendingQty: Number(o.pendingQty || 0),
    })),
    users: users.map((u) => ({
      id: u.id,
      name: cleanText(u.fullName || u.username || u.email),
    })),
    preparedBy,
    nextMprNo,
  };
}

function normalizePayload(payload = {}, fallbackPreparedBy = "") {
  const items = (Array.isArray(payload.items) ? payload.items : []).map((it, idx) => {
    const orderQty = safeNumber(it?.orderQty);
    const pastRetQty = safeNumber(it?.pastRetQty);
    const pendingQty =
      it?.pendingQty !== undefined && it?.pendingQty !== null && it?.pendingQty !== ""
        ? safeNumber(it.pendingQty)
        : Number(Math.max(0, orderQty - pastRetQty).toFixed(2));
    const retQty = safeNumber(it?.retQty);
    const conQty = safeNumber(it?.conQty);
    const shortPer =
      conQty > 0
        ? Number(((Math.max(0, conQty - retQty) / conQty) * 100).toFixed(2))
        : 0;
    const processRate = safeNumber(it?.processRate);
    const rate = safeNumber(it?.rate) || (retQty > 0 ? processRate : 0);

    return {
      id: cleanText(it?.id) || `mpr-item-${idx}-${Date.now()}`,
      designMaterial: cleanText(it?.designMaterial),
      materialName: cleanText(it?.materialName),
      mpoNo: cleanText(it?.mpoNo),
      stnNo: cleanText(it?.stnNo),
      orderQty,
      processName: cleanText(it?.processName) || "Mill Process",
      processRate,
      pastRetQty,
      pendingQty,
      retQty,
      conQty,
      shortPercent: shortPer,
      rate,
      unit: cleanText(it?.unit) || "MTR",
      takaDetails: Array.isArray(it?.takaDetails) ? it.takaDetails : [],
    };
  });

  const additionalExpenses = (
    Array.isArray(payload.additionalExpenses) ? payload.additionalExpenses : []
  ).map((e, idx) => ({
    id: cleanText(e?.id) || `mpr-exp-${idx}-${Date.now()}`,
    particulars: cleanText(e?.particulars),
    serviceProviderId: cleanText(e?.serviceProviderId) || null,
    serviceProviderName: cleanText(e?.serviceProviderName),
    lrNo: cleanText(e?.lrNo),
    amount: safeNumber(e?.amount),
  }));

  const returnQty = Number(items.reduce((s, it) => s + it.retQty, 0).toFixed(2));
  const consumeQty = Number(items.reduce((s, it) => s + it.conQty, 0).toFixed(2));
  const shortQty = Number(
    items.reduce((s, it) => s + Math.max(0, it.conQty - it.retQty), 0).toFixed(2)
  );
  const avgShortPercent = items.length
    ? Number(
        (items.reduce((s, it) => s + it.shortPercent, 0) / items.length).toFixed(2)
      )
    : 0;
  const avgRate = items.length
    ? Number((items.reduce((s, it) => s + it.rate, 0) / items.length).toFixed(2))
    : 0;
  const additionalExpenseTotal = Number(
    additionalExpenses.reduce((s, e) => s + e.amount, 0).toFixed(2)
  );

  const mpoNos = Array.from(new Set(items.map((it) => it.mpoNo).filter(Boolean))).join(
    ","
  );
  const stnNos = Array.from(new Set(items.map((it) => it.stnNo).filter(Boolean))).join(
    ","
  );

  return {
    returnDate: parseDate(payload.returnDate) || new Date(),
    partyId: cleanText(payload.partyId) || null,
    partyName: cleanText(payload.partyName),
    partyMobile: cleanText(payload.partyMobile),
    partyAddress: cleanText(payload.partyAddress),
    partyGst: cleanText(payload.partyGst),
    partyChallanNo: cleanText(payload.partyChallanNo),
    partyGatePassNo: cleanText(payload.partyGatePassNo),
    items,
    additionalExpenses,
    returnQty,
    consumeQty,
    shortQty,
    avgShortPercent,
    avgRate,
    additionalExpenseTotal,
    mpoNos,
    stnNos,
    remarks: cleanText(payload.remarks),
    checkedBy: cleanText(payload.checkedBy),
    preparedBy: cleanText(payload.preparedBy) || fallbackPreparedBy,
    status: cleanText(payload.status) || "Pending",
  };
}

export async function createMillProcessReturnRepo(userId, payload = {}) {
  await ensureMillProcessReturnTable();
  const data = normalizePayload(payload);
  if (!data.partyName) {
    const err = new Error("Select a party before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.items.length) {
    const err = new Error("Add at least one return item before saving.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const mprNo = cleanText(payload.mprNo) || (await computeNextMprNo(userId));

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "MillProcessReturn" (
      "id", "userId", "mprNo", "returnDate",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "partyChallanNo", "partyGatePassNo",
      "items", "additionalExpenses",
      "returnQty", "consumeQty", "shortQty", "avgShortPercent", "avgRate", "additionalExpenseTotal",
      "mpoNos", "stnNos",
      "remarks", "checkedBy", "preparedBy", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1,$2,$3,$4,
      $5,$6,$7,$8,$9,
      $10,$11,
      $12::jsonb,$13::jsonb,
      $14,$15,$16,$17,$18,$19,
      $20,$21,
      $22,$23,$24,$25,
      CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    )
    RETURNING ${COLS}`,
    id,
    userId,
    mprNo,
    data.returnDate,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.partyChallanNo,
    data.partyGatePassNo,
    JSON.stringify(data.items),
    JSON.stringify(data.additionalExpenses),
    data.returnQty,
    data.consumeQty,
    data.shortQty,
    data.avgShortPercent,
    data.avgRate,
    data.additionalExpenseTotal,
    data.mpoNos,
    data.stnNos,
    data.remarks,
    data.checkedBy,
    data.preparedBy,
    data.status
  );

  await syncLinkedOrders(
    userId,
    data.items.map((it) => it.mpoNo)
  );

  return inserted[0];
}

export async function updateMillProcessReturnRepo(userId, id, payload = {}) {
  await ensureMillProcessReturnTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${COLS} FROM "MillProcessReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Return not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const prevOrderNos = (Array.isArray(current.items) ? current.items : []).map(
    (it) => it?.mpoNo
  );
  const data = normalizePayload({ ...current, ...payload }, current.preparedBy);

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "MillProcessReturn"
     SET "returnDate"=$3,
         "partyId"=$4, "partyName"=$5, "partyMobile"=$6, "partyAddress"=$7, "partyGst"=$8,
         "partyChallanNo"=$9, "partyGatePassNo"=$10,
         "items"=$11::jsonb, "additionalExpenses"=$12::jsonb,
         "returnQty"=$13, "consumeQty"=$14, "shortQty"=$15, "avgShortPercent"=$16, "avgRate"=$17, "additionalExpenseTotal"=$18,
         "mpoNos"=$19, "stnNos"=$20,
         "remarks"=$21, "checkedBy"=$22, "preparedBy"=$23, "status"=$24,
         "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${COLS}`,
    id,
    userId,
    data.returnDate,
    data.partyId,
    data.partyName,
    data.partyMobile,
    data.partyAddress,
    data.partyGst,
    data.partyChallanNo,
    data.partyGatePassNo,
    JSON.stringify(data.items),
    JSON.stringify(data.additionalExpenses),
    data.returnQty,
    data.consumeQty,
    data.shortQty,
    data.avgShortPercent,
    data.avgRate,
    data.additionalExpenseTotal,
    data.mpoNos,
    data.stnNos,
    data.remarks,
    data.checkedBy,
    data.preparedBy,
    data.status
  );

  await syncLinkedOrders(userId, [
    ...prevOrderNos,
    ...data.items.map((it) => it.mpoNo),
  ]);

  return updated[0];
}

export async function deleteMillProcessReturnRepo(userId, id) {
  await ensureMillProcessReturnTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id", "items" FROM "MillProcessReturn" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Mill Process Return not found.");
    err.statusCode = 404;
    throw err;
  }
  const linkedOrderNos = (Array.isArray(existing[0].items) ? existing[0].items : []).map(
    (it) => it?.mpoNo
  );

  await prisma.$queryRawUnsafe(
    `DELETE FROM "MillProcessReturn" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );

  await syncLinkedOrders(userId, linkedOrderNos);
  return { deletedId: id };
}
