import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureStockTransferOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StockTransferOrder" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "stnOrderNo" TEXT NOT NULL,
      "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expReqDate" TIMESTAMP(3),
      "department" TEXT NOT NULL DEFAULT '',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "referenceNo" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StockTransferOrder_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StockTransferOrder_userId_idx" ON "StockTransferOrder" ("userId")
  `);
  tableEnsured = true;
}

function getFiscalYearLabel(date = new Date()) {
  const yr = date.getFullYear();
  const m = date.getMonth() + 1;
  const fyStart = m >= 4 ? yr : yr - 1;
  return `${fyStart}-${fyStart + 1}`;
}

async function getNextStnOrderNo(userId) {
  const fy = getFiscalYearLabel();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "stnOrderNo" FROM "StockTransferOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const match = String(r.stnOrderNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `STNO/${fy}/${maxSeq + 1}`;
}

const DEFAULT_DEPARTMENTS = [
  "Pre Job Work",
  "Mill Process",
  "Cutting",
  "Stitching",
  "Finishing",
  "Packing",
];

export const getStockTransferOrdersRepo = async (userId) => {
  await ensureStockTransferOrderTable();

  const [orders, nextStnOrderNo, materials, parties, user, dropdownDepts] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT * FROM "StockTransferOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      getNextStnOrderNo(userId),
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
      prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true, username: true, email: true, departments: true },
      }),
      prisma.dropdownOption.findMany({
        where: { userId, field: "department", isActive: true },
        select: { label: true, value: true },
      }),
    ]);

  // Fetch ProductionTarget lots if table exists
  let lots = [];
  try {
    const lotRows = await prisma.$queryRawUnsafe(
      `SELECT "lotNo", "productSku" FROM "ProductionTarget" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    );
    if (Array.isArray(lotRows)) {
      lots = lotRows.map((l) => ({
        lotNo: l.lotNo,
        productSku: l.productSku || "",
      }));
    }
  } catch {
    lots = [];
  }

  // Build material options from Material + MaterialVariant
  const materialOptions = [];
  for (const m of materials) {
    const baseRate = Number(m.materialCost || 0);
    const baseStock = Number(m.openingStock || 0);
    const unit = m.unit || "Pcs";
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
      });
    }
  }

  const deptSet = new Set(DEFAULT_DEPARTMENTS);
  for (const d of dropdownDepts || []) {
    const name = String(d.label || d.value || "").trim();
    if (name) deptSet.add(name);
  }
  for (const d of user?.departments || []) {
    const name = String(d || "").trim();
    if (name) deptSet.add(name);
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
    nextStnOrderNo,
    materials: materialOptions,
    parties: formattedParties,
    lots,
    departments: Array.from(deptSet),
    preparedBy: user?.fullName || user?.username || user?.email || "OrderOS User",
  };
};

function sanitizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((it) => {
      const materialName = String(it?.materialName || "").trim();
      const rate = Number(it?.rate) || 0;
      const quantity = Number(it?.quantity) || 0;
      const realStock = Number(it?.realStock) || 0;
      const availableStock = Number(it?.availableStock) || 0;
      const partyAvailableStock = Number(it?.partyAvailableStock) || 0;
      const unit = String(it?.unit || "Pcs").trim() || "Pcs";
      const amount = Number((rate * quantity).toFixed(2));
      return {
        materialId: it?.materialId ? String(it.materialId) : "",
        materialName,
        rate,
        quantity,
        realStock,
        availableStock,
        partyAvailableStock,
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

export const createStockTransferOrderRepo = async (userId, payload = {}) => {
  await ensureStockTransferOrderTable();

  const items = sanitizeItems(payload.items);
  if (items.length === 0) {
    const err = new Error("Please add at least one material item.");
    err.statusCode = 400;
    throw err;
  }

  const orderQty = items.reduce((s, it) => s + it.quantity, 0);
  if (orderQty <= 0) {
    const err = new Error("Order quantity must be greater than 0.");
    err.statusCode = 400;
    throw err;
  }

  const totalAmount = Number(
    items.reduce((s, it) => s + it.amount, 0).toFixed(2)
  );
  const stnQty = Number(payload.stnQty) || 0;
  const stnOrderNo =
    String(payload.stnOrderNo || "").trim() || (await getNextStnOrderNo(userId));
  const orderDate = parseOptionalDate(payload.orderDate) || new Date();
  const expReqDate = parseOptionalDate(payload.expReqDate);
  const department = String(payload.department || "").trim();
  const lotNo = String(payload.lotNo || "").trim();
  const productSku = String(payload.productSku || "").trim();
  const referenceNo = String(payload.referenceNo || "").trim();
  const partyId = payload.partyId ? String(payload.partyId).trim() : null;
  const partyName = payload.partyName ? String(payload.partyName).trim() : null;
  const partyMobile = payload.partyMobile
    ? String(payload.partyMobile).trim()
    : null;
  const partyAddress = payload.partyAddress
    ? String(payload.partyAddress).trim()
    : null;
  const partyGstin = payload.partyGstin ? String(payload.partyGstin).trim() : null;
  const remarks = String(payload.remarks || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const status = ["Pending", "Partial", "Completed"].includes(payload.status)
    ? payload.status
    : "Pending";

  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "StockTransferOrder" (
      "id", "userId", "stnOrderNo", "orderDate", "expReqDate",
      "department", "lotNo", "productSku", "referenceNo",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "items", "orderQty", "stnQty", "totalAmount",
      "remarks", "preparedBy", "status", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9,
      $10, $11, $12, $13, $14,
      $15::jsonb, $16, $17, $18,
      $19, $20, $21, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    stnOrderNo,
    orderDate,
    expReqDate,
    department,
    lotNo,
    productSku,
    referenceNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(items),
    orderQty,
    stnQty,
    totalAmount,
    remarks,
    preparedBy,
    status
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT * FROM "StockTransferOrder" WHERE "id" = $1`,
    id
  );
  return created[0];
};

export const updateStockTransferOrderRepo = async (userId, id, payload = {}) => {
  await ensureStockTransferOrderTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT * FROM "StockTransferOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Stock transfer order not found.");
    err.statusCode = 404;
    throw err;
  }
  const cur = existing[0];

  const status =
    payload.status !== undefined &&
    ["Pending", "Partial", "Completed"].includes(payload.status)
      ? payload.status
      : cur.status;
  const stnQty =
    payload.stnQty !== undefined ? Number(payload.stnQty) || 0 : Number(cur.stnQty || 0);
  const remarks =
    payload.remarks !== undefined ? String(payload.remarks) : cur.remarks;

  const orderDate =
    payload.orderDate !== undefined
      ? parseOptionalDate(payload.orderDate) || cur.orderDate
      : cur.orderDate;
  const expReqDate =
    payload.expReqDate !== undefined
      ? parseOptionalDate(payload.expReqDate)
      : cur.expReqDate;
  const department =
    payload.department !== undefined ? String(payload.department || "").trim() : cur.department;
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

  let items = Array.isArray(cur.items) ? cur.items : [];
  let orderQty = Number(cur.orderQty || 0);
  let totalAmount = Number(cur.totalAmount || 0);
  if (payload.items !== undefined) {
    items = sanitizeItems(payload.items);
    if (items.length === 0) {
      const err = new Error("Please add at least one material item.");
      err.statusCode = 400;
      throw err;
    }
    orderQty = items.reduce((s, it) => s + it.quantity, 0);
    if (orderQty <= 0) {
      const err = new Error("Order quantity must be greater than 0.");
      err.statusCode = 400;
      throw err;
    }
    totalAmount = Number(items.reduce((s, it) => s + it.amount, 0).toFixed(2));
  }

  await prisma.$executeRawUnsafe(
    `UPDATE "StockTransferOrder" SET
      "status" = $1,
      "stnQty" = $2,
      "remarks" = $3,
      "orderDate" = $4,
      "expReqDate" = $5,
      "department" = $6,
      "lotNo" = $7,
      "productSku" = $8,
      "referenceNo" = $9,
      "partyId" = $10,
      "partyName" = $11,
      "partyMobile" = $12,
      "partyAddress" = $13,
      "partyGstin" = $14,
      "preparedBy" = $15,
      "items" = $16::jsonb,
      "orderQty" = $17,
      "totalAmount" = $18,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $19 AND "userId" = $20`,
    status,
    stnQty,
    remarks,
    orderDate,
    expReqDate,
    department,
    lotNo,
    productSku,
    referenceNo,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    preparedBy,
    JSON.stringify(items),
    orderQty,
    totalAmount,
    id,
    userId
  );

  const updated = await prisma.$queryRawUnsafe(
    `SELECT * FROM "StockTransferOrder" WHERE "id" = $1`,
    id
  );
  return updated[0];
};

export const deleteStockTransferOrderRepo = async (userId, id) => {
  await ensureStockTransferOrderTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "StockTransferOrder" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Stock transfer order not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "StockTransferOrder" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
