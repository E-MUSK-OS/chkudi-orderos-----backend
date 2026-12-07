import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureCuttingLayerReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CuttingLayerReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "cplrNo" TEXT NOT NULL,
      "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "layerDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "returnMaterials" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "noOfBatch" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "noOfLayers" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "noOfPcs" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CuttingLayerReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingLayerReturn" ADD COLUMN IF NOT EXISTS "checkedBy" TEXT NOT NULL DEFAULT ''
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CuttingLayerReturn_userId_idx" ON "CuttingLayerReturn" ("userId")
  `);
  tableEnsured = true;
}

const CPLR_SELECT_COLS = `
  "id", "userId", "cplrNo", "entryDate", "worksiteType",
  "lotNo", "productSku",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "layerDetails", "returnMaterials",
  "noOfBatch", "noOfLayers", "noOfPcs",
  "remarks", "preparedBy", "checkedBy", "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextCplrNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `CPLR/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "cplrNo" FROM "CuttingLayerReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.cplrNo || "");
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
        status: String(r.status || "Open"),
        startDate: r.startDate || r.createdAt || null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCuttingOrdersSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "orderNo", "lotNo", "productSku", "worksiteType", "partyId", "partyName", "orderQty", "sizes", "items", "status"
       FROM "CuttingOrder"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function summarizePayload(payload) {
  const lots = Array.isArray(payload.lots) ? payload.lots : [];
  const layerDetails = Array.isArray(payload.layerDetails)
    ? payload.layerDetails
    : [];
  const returnMaterials = Array.isArray(payload.returnMaterials)
    ? payload.returnMaterials
    : [];

  const lotNos = lots
    .map((l) => String(l.lotNo || "").trim())
    .filter(Boolean);
  const skus = lots
    .map((l) => String(l.productSku || "").trim())
    .filter(Boolean);

  const computedBatches =
    layerDetails.length > 0
      ? new Set(
          layerDetails
            .map((r) => String(r.batchNo || "").trim())
            .filter(Boolean)
        ).size || layerDetails.length
      : lots.reduce((s, l) => s + (Number(l.batches) || 0), 0);

  const computedLayers =
    layerDetails.length > 0
      ? layerDetails.reduce(
          (s, r) => s + (Number(r.layerCount ?? r.layers) || 0),
          0
        )
      : lots.reduce((s, l) => s + (Number(l.layers) || 0), 0);

  const computedPcs =
    layerDetails.length > 0
      ? layerDetails.reduce(
          (s, r) => s + (Number(r.totalPcs ?? r.pcs) || 0),
          0
        )
      : lots.reduce((s, l) => s + (Number(l.pcs) || 0), 0);

  return {
    lots,
    layerDetails,
    returnMaterials,
    lotNo: String(payload.lotNo || lotNos.join(", ")).trim(),
    productSku: String(payload.productSku || skus.join(", ")).trim(),
    noOfBatch:
      payload.noOfBatch !== undefined
        ? Number(payload.noOfBatch || 0)
        : computedBatches,
    noOfLayers:
      payload.noOfLayers !== undefined
        ? Number(payload.noOfLayers || 0)
        : computedLayers,
    noOfPcs:
      payload.noOfPcs !== undefined
        ? Number(payload.noOfPcs || 0)
        : computedPcs,
  };
}

export const getCuttingLayerReturnsRepo = async (userId) => {
  await ensureCuttingLayerReturnTable();

  const [records, nextCplrNo, materials, parties, lots, cuttingOrders, user] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${CPLR_SELECT_COLS} FROM "CuttingLayerReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextCplrNo(userId),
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
      fetchCuttingOrdersSafely(userId),
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, fullName: true, username: true, email: true },
      }),
    ]);

  const materialOptions = (materials || []).map((m) => ({
    id: m.id,
    materialName: m.materialName,
    sku: m.sku || m.masterSku,
    rate: Number(m.materialCost || 0),
    realStock: Number(m.openingStock || 0),
    availableStock: Number(m.openingStock || 0),
    unit: m.unit || "KG",
    width: Number(m.width || 0),
    gsm: Number(m.gsm || 0),
  }));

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
    records: Array.isArray(records) ? records : [],
    nextCplrNo,
    materials: materialOptions,
    parties: formattedParties,
    lots,
    cuttingOrders,
    preparedBy:
      user?.fullName || user?.username || user?.email || "OrderOS User",
  };
};

export const createCuttingLayerReturnRepo = async (userId, payload) => {
  await ensureCuttingLayerReturnTable();

  const id = crypto.randomUUID();
  const cplrNo =
    String(payload.cplrNo || "").trim() || (await computeNextCplrNo(userId));
  const entryDate = payload.entryDate
    ? new Date(payload.entryDate)
    : new Date();
  const worksiteType = String(payload.worksiteType || "In House").trim();

  const summary = summarizePayload(payload);
  const remarks = String(payload.remarks || "");
  const preparedBy = String(payload.preparedBy || "");
  const checkedBy = String(payload.checkedBy || "");

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "CuttingLayerReturn" (
      "id", "userId", "cplrNo", "entryDate", "worksiteType",
      "lotNo", "productSku",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "layerDetails", "returnMaterials",
      "noOfBatch", "noOfLayers", "noOfPcs",
      "remarks", "preparedBy", "checkedBy", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7,
      $8, $9, $10, $11, $12,
      $13::jsonb, $14::jsonb, $15::jsonb,
      $16, $17, $18,
      $19, $20, $21, NOW(), NOW()
    )
    RETURNING ${CPLR_SELECT_COLS}`,
    id,
    userId,
    cplrNo,
    entryDate,
    worksiteType,
    summary.lotNo,
    summary.productSku,
    payload.partyId || null,
    payload.partyName || null,
    payload.partyMobile || null,
    payload.partyAddress || null,
    payload.partyGstin || null,
    JSON.stringify(summary.lots),
    JSON.stringify(summary.layerDetails),
    JSON.stringify(summary.returnMaterials),
    summary.noOfBatch,
    summary.noOfLayers,
    summary.noOfPcs,
    remarks,
    preparedBy,
    checkedBy
  );

  return rows[0];
};

export const updateCuttingLayerReturnRepo = async (userId, id, payload) => {
  await ensureCuttingLayerReturnTable();

  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT ${CPLR_SELECT_COLS} FROM "CuttingLayerReturn" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (!existingRows || existingRows.length === 0) {
    const err = new Error("Cutting Layer & Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  const existing = existingRows[0];

  const cplrNo = String(payload.cplrNo ?? existing.cplrNo);
  const entryDate = payload.entryDate
    ? new Date(payload.entryDate)
    : existing.entryDate;
  const worksiteType = String(
    payload.worksiteType ?? existing.worksiteType ?? "In House"
  );

  const mergedPayload = {
    lots: payload.lots !== undefined ? payload.lots : existing.lots,
    layerDetails:
      payload.layerDetails !== undefined
        ? payload.layerDetails
        : existing.layerDetails,
    returnMaterials:
      payload.returnMaterials !== undefined
        ? payload.returnMaterials
        : existing.returnMaterials,
    lotNo: payload.lotNo !== undefined ? payload.lotNo : existing.lotNo,
    productSku:
      payload.productSku !== undefined
        ? payload.productSku
        : existing.productSku,
    noOfBatch: payload.noOfBatch,
    noOfLayers: payload.noOfLayers,
    noOfPcs: payload.noOfPcs,
  };
  const summary = summarizePayload(mergedPayload);

  const partyId =
    payload.partyId !== undefined ? payload.partyId : existing.partyId;
  const partyName =
    payload.partyName !== undefined ? payload.partyName : existing.partyName;
  const partyMobile =
    payload.partyMobile !== undefined
      ? payload.partyMobile
      : existing.partyMobile;
  const partyAddress =
    payload.partyAddress !== undefined
      ? payload.partyAddress
      : existing.partyAddress;
  const partyGstin =
    payload.partyGstin !== undefined
      ? payload.partyGstin
      : existing.partyGstin;
  const remarks =
    payload.remarks !== undefined ? String(payload.remarks) : existing.remarks;
  const preparedBy =
    payload.preparedBy !== undefined
      ? String(payload.preparedBy)
      : existing.preparedBy;
  const checkedBy =
    payload.checkedBy !== undefined
      ? String(payload.checkedBy)
      : existing.checkedBy || "";

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "CuttingLayerReturn"
     SET "cplrNo" = $3,
         "entryDate" = $4,
         "worksiteType" = $5,
         "lotNo" = $6,
         "productSku" = $7,
         "partyId" = $8,
         "partyName" = $9,
         "partyMobile" = $10,
         "partyAddress" = $11,
         "partyGstin" = $12,
         "lots" = $13::jsonb,
         "layerDetails" = $14::jsonb,
         "returnMaterials" = $15::jsonb,
         "noOfBatch" = $16,
         "noOfLayers" = $17,
         "noOfPcs" = $18,
         "remarks" = $19,
         "preparedBy" = $20,
         "checkedBy" = $21,
         "updatedAt" = NOW()
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${CPLR_SELECT_COLS}`,
    id,
    userId,
    cplrNo,
    entryDate,
    worksiteType,
    summary.lotNo,
    summary.productSku,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(summary.lots),
    JSON.stringify(summary.layerDetails),
    JSON.stringify(summary.returnMaterials),
    summary.noOfBatch,
    summary.noOfLayers,
    summary.noOfPcs,
    remarks,
    preparedBy,
    checkedBy
  );

  return rows[0];
};

export const deleteCuttingLayerReturnRepo = async (userId, id) => {
  await ensureCuttingLayerReturnTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "CuttingLayerReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!rows || rows.length === 0) {
    const err = new Error("Cutting Layer & Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deleted: true };
};
