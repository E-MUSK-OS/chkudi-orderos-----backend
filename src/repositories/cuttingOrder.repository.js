import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureCuttingOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CuttingOrder" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expReqDate" TIMESTAMP(3),
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "referenceNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "sizes" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "cutQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CuttingOrder_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingOrder" ADD COLUMN IF NOT EXISTS "worksiteType" TEXT NOT NULL DEFAULT 'In House'
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingOrder" ADD COLUMN IF NOT EXISTS "sizes" JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CuttingOrder_userId_idx" ON "CuttingOrder" ("userId")
  `);
  tableEnsured = true;
}

const CUTTING_SELECT_COLS = `
  "id", "userId", "orderNo", "orderDate", "expReqDate", "worksiteType",
  "lotNo", "productSku", "referenceNo",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "sizes", "items", "orderQty", "cutQty", "totalAmount",
  "remarks", "preparedBy", "status", "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextOrderNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `CPO/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "orderNo" FROM "CuttingOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.orderNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function fetchLotsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "lotNo", "productSku", "category", "totalQty", "sizeDetails", "partyName", "status", "startDate", "createdAt"
       FROM "ProductionTarget"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    const seen = new Set();
    const out = [];
    for (const r of rows || []) {
      const lotNo = String(r.lotNo || "").trim();
      if (!lotNo || seen.has(lotNo)) continue;
      seen.add(lotNo);
      out.push({
        lotNo,
        productSku: String(r.productSku || "").trim(),
        category: String(r.category || "").trim(),
        totalQty: Number(r.totalQty || 0),
        sizes: Array.isArray(r.sizeDetails) ? r.sizeDetails : [],
        partyName: String(r.partyName || "").trim(),
        status: String(r.status || "In Progress"),
        startDate: r.startDate || r.createdAt || null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export const getCuttingOrdersRepo = async (userId) => {
  await ensureCuttingOrderTable();

  const [orders, nextOrderNo, materials, parties, lots, user] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${CUTTING_SELECT_COLS} FROM "CuttingOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    computeNextOrderNo(userId),
    prisma.material.findMany({
      where: { userId, isActive: true },
      select: {
        id: true,
        materialName: true,
        masterSku: true,
        sku: true,
        unit: true,
        materialCost: true,
        openingStock: true,
        width: true,
        gsm: true,
        brand: true,
        variants: {
          where: { isActive: true },
          select: { id: true, variantSku: true },
        },
      },
      orderBy: { materialName: "asc" },
    }),
    prisma.party.findMany({
      where: { userId, isActive: true },
      select: {
        id: true,
        partyName: true,
        phone: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
        gstin: true,
      },
      orderBy: { partyName: "asc" },
    }),
    fetchLotsSafely(userId),
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, username: true, email: true },
    }),
  ]);

  const materialOptions = [];
  for (const m of materials || []) {
    const baseRate = Number(m.materialCost || 0);
    const baseStock = Number(m.openingStock || 0);
    const unit = m.unit || "Pcs";
    const width = Number(m.width || 0);
    const gsm = Number(m.gsm || 0);
    const brand = m.brand || "";
    if (Array.isArray(m.variants) && m.variants.length > 0) {
      for (const v of m.variants) {
        materialOptions.push({
          id: v.id,
          materialName: v.variantSku || m.materialName,
          sku: v.variantSku || m.sku || m.masterSku,
          rate: baseRate,
          realStock: baseStock,
          availableStock: baseStock,
          unit,
          width,
          gsm,
          brand,
        });
      }
    } else {
      materialOptions.push({
        id: m.id,
        materialName: m.materialName,
        sku: m.sku || m.masterSku,
        rate: baseRate,
        realStock: baseStock,
        availableStock: baseStock,
        unit,
        width,
        gsm,
        brand,
      });
    }
  }

  const formattedParties = (parties || []).map((p) => ({
    id: p.id,
    partyName: p.partyName,
    mobile: p.phone || "",
    address: [p.addressLine1, p.addressLine2, p.city, p.state]
      .filter(Boolean)
      .join(", "),
    gstin: p.gstin || "",
  }));

  return {
    orders: Array.isArray(orders) ? orders : [],
    nextOrderNo,
    materials: materialOptions,
    parties: formattedParties,
    lots,
    preparedBy: user?.fullName || user?.username || user?.email || "OrderOS User",
  };
};

function sanitizeSizes(rawSizes) {
  if (!Array.isArray(rawSizes)) return [];
  return rawSizes
    .map((s) => ({
      size: String(s?.size || "").trim(),
      target: Number(s?.target) || 0,
      pending: Number(s?.pending) || 0,
      order: Number(s?.order) || 0,
    }))
    .filter((s) => s.size !== "");
}

function sanitizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((it) => {
      const materialName = String(it?.materialName || "").trim();
      const rate = Number(it?.rate) || 0;
      const quantity = Number(it?.quantity) || 0;
      const avgConsumption = Number(it?.avgConsumption) || 0;
      const requiredQty = Number(it?.requiredQty) || 0;
      const realStock = Number(it?.realStock) || 0;
      const availableStock = Number(it?.availableStock) || 0;
      const partyAvailableStock = Number(it?.partyAvailableStock) || 0;
      const alteration = Number(it?.alteration) || 0;
      const unit = String(it?.unit || "Pcs").trim() || "Pcs";
      const amount = Number((rate * (quantity || requiredQty)).toFixed(2));
      return {
        materialId: it?.materialId ? String(it.materialId) : "",
        materialName,
        rate,
        quantity,
        avgConsumption,
        requiredQty,
        realStock,
        availableStock,
        partyAvailableStock,
        alteration,
        unit,
        amount,
      };
    })
    .filter((it) => it.materialName !== "");
}

function parseOptionalDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const createCuttingOrderRepo = async (userId, payload = {}) => {
  await ensureCuttingOrderTable();

  const sizes = sanitizeSizes(payload.sizes);
  const items = sanitizeItems(payload.items);

  const sizeOrderQty = sizes.reduce((s, sz) => s + sz.order, 0);
  const itemOrderQty = items.reduce((s, it) => s + it.quantity, 0);
  const orderQty = sizeOrderQty > 0 ? sizeOrderQty : itemOrderQty;

  if (sizes.length === 0 && items.length === 0) {
    const err = new Error("Please select a lot or add cutting details.");
    err.statusCode = 400;
    throw err;
  }
  if (orderQty <= 0) {
    const err = new Error("Order quantity must be greater than 0.");
    err.statusCode = 400;
    throw err;
  }

  const totalAmount = Number(items.reduce((s, it) => s + it.amount, 0).toFixed(2));
  const id = crypto.randomUUID();
  const orderNo =
    String(payload.orderNo || "").trim() || (await computeNextOrderNo(userId));
  const orderDate = parseOptionalDate(payload.orderDate) || new Date();
  const expReqDate = parseOptionalDate(payload.expReqDate);
  const worksiteType = String(payload.worksiteType || "In House").trim() || "In House";
  const lotNo = String(payload.lotNo || "").trim();
  const productSku = String(payload.productSku || "").trim();
  const referenceNo = String(payload.referenceNo || "").trim();
  const partyId = payload.partyId ? String(payload.partyId) : null;
  const partyName = payload.partyName ? String(payload.partyName) : null;
  const partyMobile = payload.partyMobile ? String(payload.partyMobile) : null;
  const partyAddress = payload.partyAddress ? String(payload.partyAddress) : null;
  const partyGstin = payload.partyGstin ? String(payload.partyGstin) : null;
  const remarks = String(payload.remarks || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const cutQty = Number(payload.cutQty) || 0;
  const status = [
    "Open",
    "Paused",
    "Closed",
    "Pending",
    "Partial",
    "Completed",
  ].includes(payload.status)
    ? payload.status
    : "Open";

  await prisma.$executeRawUnsafe(
    `INSERT INTO "CuttingOrder" (
      "id", "userId", "orderNo", "orderDate", "expReqDate", "worksiteType",
      "lotNo", "productSku", "referenceNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "sizes", "items", "orderQty", "cutQty", "totalAmount",
      "remarks", "preparedBy", "status", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9,
      $10, $11, $12, $13, $14,
      $15::jsonb, $16::jsonb, $17, $18, $19,
      $20, $21, $22, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    orderNo,
    orderDate,
    expReqDate,
    worksiteType,
    lotNo,
    productSku,
    referenceNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(sizes),
    JSON.stringify(items),
    orderQty,
    cutQty,
    totalAmount,
    remarks,
    preparedBy,
    status
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT ${CUTTING_SELECT_COLS} FROM "CuttingOrder" WHERE "id" = $1`,
    id
  );
  return created[0];
};

export const updateCuttingOrderRepo = async (userId, id, payload = {}) => {
  await ensureCuttingOrderTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${CUTTING_SELECT_COLS} FROM "CuttingOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Cutting order not found.");
    err.statusCode = 404;
    throw err;
  }
  const cur = existing[0];

  const status =
    payload.status !== undefined &&
    ["Open", "Paused", "Closed", "Pending", "Partial", "Completed"].includes(
      payload.status
    )
      ? payload.status
      : cur.status;
  const cutQty =
    payload.cutQty !== undefined ? Number(payload.cutQty) || 0 : Number(cur.cutQty || 0);
  const remarks =
    payload.remarks !== undefined ? String(payload.remarks) : cur.remarks;
  const worksiteType =
    payload.worksiteType !== undefined
      ? String(payload.worksiteType || "In House").trim()
      : cur.worksiteType || "In House";

  const orderDate =
    payload.orderDate !== undefined
      ? parseOptionalDate(payload.orderDate) || cur.orderDate
      : cur.orderDate;
  const expReqDate =
    payload.expReqDate !== undefined
      ? parseOptionalDate(payload.expReqDate)
      : cur.expReqDate;
  const lotNo =
    payload.lotNo !== undefined ? String(payload.lotNo || "").trim() : cur.lotNo;
  const productSku =
    payload.productSku !== undefined ? String(payload.productSku || "").trim() : cur.productSku;
  const referenceNo =
    payload.referenceNo !== undefined ? String(payload.referenceNo || "").trim() : cur.referenceNo;
  const partyId =
    payload.partyId !== undefined ? (payload.partyId ? String(payload.partyId) : null) : cur.partyId;
  const partyName =
    payload.partyName !== undefined ? (payload.partyName ? String(payload.partyName) : null) : cur.partyName;
  const partyMobile =
    payload.partyMobile !== undefined ? (payload.partyMobile ? String(payload.partyMobile) : null) : cur.partyMobile;
  const partyAddress =
    payload.partyAddress !== undefined ? (payload.partyAddress ? String(payload.partyAddress) : null) : cur.partyAddress;
  const partyGstin =
    payload.partyGstin !== undefined ? (payload.partyGstin ? String(payload.partyGstin) : null) : cur.partyGstin;
  const preparedBy =
    payload.preparedBy !== undefined ? String(payload.preparedBy || "").trim() : cur.preparedBy;

  const sizes =
    payload.sizes !== undefined
      ? sanitizeSizes(payload.sizes)
      : Array.isArray(cur.sizes)
      ? cur.sizes
      : [];
  const items =
    payload.items !== undefined
      ? sanitizeItems(payload.items)
      : Array.isArray(cur.items)
      ? cur.items
      : [];

  let orderQty = Number(cur.orderQty || 0);
  if (payload.sizes !== undefined || payload.items !== undefined) {
    const sizeOrderQty = sizes.reduce((s, sz) => s + (Number(sz.order) || 0), 0);
    const itemOrderQty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    orderQty = sizeOrderQty > 0 ? sizeOrderQty : itemOrderQty;
  }
  const totalAmount = Number(
    items.reduce((s, it) => s + (Number(it.amount) || 0), 0).toFixed(2)
  );

  await prisma.$executeRawUnsafe(
    `UPDATE "CuttingOrder" SET
      "status" = $1,
      "cutQty" = $2,
      "remarks" = $3,
      "worksiteType" = $4,
      "orderDate" = $5,
      "expReqDate" = $6,
      "lotNo" = $7,
      "productSku" = $8,
      "referenceNo" = $9,
      "partyId" = $10,
      "partyName" = $11,
      "partyMobile" = $12,
      "partyAddress" = $13,
      "partyGstin" = $14,
      "preparedBy" = $15,
      "sizes" = $16::jsonb,
      "items" = $17::jsonb,
      "orderQty" = $18,
      "totalAmount" = $19,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $20 AND "userId" = $21`,
    status,
    cutQty,
    remarks,
    worksiteType,
    orderDate,
    expReqDate,
    lotNo,
    productSku,
    referenceNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    preparedBy,
    JSON.stringify(sizes),
    JSON.stringify(items),
    orderQty,
    totalAmount,
    id,
    userId
  );

  const updated = await prisma.$queryRawUnsafe(
    `SELECT ${CUTTING_SELECT_COLS} FROM "CuttingOrder" WHERE "id" = $1`,
    id
  );
  return updated[0];
};

export const deleteCuttingOrderRepo = async (userId, id) => {
  await ensureCuttingOrderTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "CuttingOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Cutting order not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "CuttingOrder" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
