import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureCuttingReturnTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CuttingReturn" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "cprNo" TEXT NOT NULL,
      "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "bundleMode" TEXT NOT NULL DEFAULT 'Manual',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT,
      "partyName" TEXT,
      "partyMobile" TEXT,
      "partyAddress" TEXT,
      "partyGstin" TEXT,
      "lots" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "bundleCount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CuttingReturn_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingReturn" ADD COLUMN IF NOT EXISTS "bundleMode" TEXT NOT NULL DEFAULT 'Manual'
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingReturn" ADD COLUMN IF NOT EXISTS "sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingReturn" ADD COLUMN IF NOT EXISTS "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingReturn" ADD COLUMN IF NOT EXISTS "cuttingOrderStatus" TEXT NOT NULL DEFAULT 'Open'
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "CuttingReturn" ADD COLUMN IF NOT EXISTS "jobWorkDispatches" JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CuttingReturn_userId_idx" ON "CuttingReturn" ("userId")
  `);
  tableEnsured = true;
}

const CPR_SELECT_COLS = `
  "id", "userId", "cprNo", "returnDate", "worksiteType", "bundleMode",
  "lotNo", "productSku",
  "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
  "lots", "bundles", "sizeDetails",
  "bundleCount", "returnQty", "shortQty", "totalAmount",
  "remarks", "preparedBy", "checkedBy", "cuttingOrderStatus", "jobWorkDispatches",
  "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextCprNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `CPR/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "cprNo" FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.cprNo || "");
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
      `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "totalQty", "sizeDetails", "partyName", "status", "startDate", "createdAt"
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
        color: String(r.color || "").trim(),
        imageUrl: r.imageUrl || null,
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
      `SELECT "id", "orderNo", "lotNo", "productSku", "worksiteType", "partyId", "partyName", "orderQty", "sizes", "status"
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

async function fetchLayerReturnsSafely(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "cplrNo", "entryDate", "lotNo", "productSku", "lots", "layerDetails", "noOfBatch", "noOfLayers", "noOfPcs"
       FROM "CuttingLayerReturn"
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
  const bundles = Array.isArray(payload.bundles) ? payload.bundles : [];
  const sizeDetails = Array.isArray(payload.sizeDetails)
    ? payload.sizeDetails
    : [];

  const lotNos = lots
    .map((l) => String(l.lotNo || "").trim())
    .filter(Boolean);
  const skus = lots
    .map((l) => String(l.productSku || "").trim())
    .filter(Boolean);

  const computedBundleCount =
    sizeDetails.length > 0
      ? sizeDetails.reduce((s, r) => s + (Number(r.bundleCount) || 0), 0)
      : bundles.length > 0
        ? new Set(
            bundles
              .map((b) => String(b.bundleNo || b.batchNo || "").trim())
              .filter(Boolean)
          ).size || bundles.length
        : 0;

  const computedReturnQty =
    sizeDetails.length > 0
      ? sizeDetails.reduce((s, r) => s + (Number(r.receivedQty) || 0), 0)
      : bundles.reduce((s, b) => s + (Number(b.returnQty) || 0), 0);
  const computedShortQty =
    sizeDetails.length > 0
      ? sizeDetails.reduce((s, r) => s + (Number(r.shortQty) || 0), 0)
      : bundles.reduce((s, b) => s + (Number(b.shortQty) || 0), 0);
  const computedTotalAmount = sizeDetails.reduce(
    (s, r) => s + (Number(r.amount) || 0),
    0
  );

  return {
    lots,
    bundles,
    sizeDetails,
    lotNo: String(payload.lotNo || lotNos.join(", ")).trim(),
    productSku: String(payload.productSku || skus.join(", ")).trim(),
    bundleCount:
      payload.bundleCount !== undefined
        ? Number(payload.bundleCount || 0)
        : computedBundleCount,
    returnQty:
      payload.returnQty !== undefined
        ? Number(payload.returnQty || 0)
        : computedReturnQty,
    shortQty:
      payload.shortQty !== undefined
        ? Number(payload.shortQty || 0)
        : computedShortQty,
    totalAmount:
      payload.totalAmount !== undefined
        ? Number(payload.totalAmount || 0)
        : computedTotalAmount,
  };
}

export const getCuttingReturnsRepo = async (userId) => {
  await ensureCuttingReturnTable();

  const [records, nextCprNo, parties, lots, cuttingOrders, layerReturns, user] =
    await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT ${CPR_SELECT_COLS} FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      computeNextCprNo(userId),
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
      fetchLayerReturnsSafely(userId),
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, fullName: true, username: true, email: true },
      }),
    ]);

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
    nextCprNo,
    parties: formattedParties,
    lots,
    cuttingOrders,
    layerReturns,
    preparedBy:
      user?.fullName || user?.username || user?.email || "OrderOS User",
  };
};

export const createCuttingReturnRepo = async (userId, payload) => {
  await ensureCuttingReturnTable();

  const id = crypto.randomUUID();
  const cprNo =
    String(payload.cprNo || "").trim() || (await computeNextCprNo(userId));
  const returnDate = payload.returnDate
    ? new Date(payload.returnDate)
    : new Date();
  const worksiteType = String(payload.worksiteType || "In House").trim();
  const bundleMode = String(payload.bundleMode || "Manual").trim();

  const summary = summarizePayload(payload);
  const remarks = String(payload.remarks || "");
  const preparedBy = String(payload.preparedBy || "");
  const checkedBy = String(payload.checkedBy || "");
  const cuttingOrderStatus = String(payload.cuttingOrderStatus || "Open").trim() || "Open";
  const jobWorkDispatches = Array.isArray(payload.jobWorkDispatches)
    ? payload.jobWorkDispatches
    : [];

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "CuttingReturn" (
      "id", "userId", "cprNo", "returnDate", "worksiteType", "bundleMode",
      "lotNo", "productSku",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGstin",
      "lots", "bundles", "sizeDetails",
      "bundleCount", "returnQty", "shortQty", "totalAmount",
      "remarks", "preparedBy", "checkedBy", "cuttingOrderStatus", "jobWorkDispatches",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8,
      $9, $10, $11, $12, $13,
      $14::jsonb, $15::jsonb, $16::jsonb,
      $17, $18, $19, $20,
      $21, $22, $23, $24, $25::jsonb,
      NOW(), NOW()
    )
    RETURNING ${CPR_SELECT_COLS}`,
    id,
    userId,
    cprNo,
    returnDate,
    worksiteType,
    bundleMode,
    summary.lotNo,
    summary.productSku,
    payload.partyId || null,
    payload.partyName || null,
    payload.partyMobile || null,
    payload.partyAddress || null,
    payload.partyGstin || null,
    JSON.stringify(summary.lots),
    JSON.stringify(summary.bundles),
    JSON.stringify(summary.sizeDetails),
    summary.bundleCount,
    summary.returnQty,
    summary.shortQty,
    summary.totalAmount,
    remarks,
    preparedBy,
    checkedBy,
    cuttingOrderStatus,
    JSON.stringify(jobWorkDispatches)
  );

  return rows[0];
};

export const updateCuttingReturnRepo = async (userId, id, payload) => {
  await ensureCuttingReturnTable();

  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT ${CPR_SELECT_COLS} FROM "CuttingReturn" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  if (!existingRows || existingRows.length === 0) {
    const err = new Error("Cutting Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  const existing = existingRows[0];

  const cprNo = String(payload.cprNo ?? existing.cprNo);
  const returnDate = payload.returnDate
    ? new Date(payload.returnDate)
    : existing.returnDate;
  const worksiteType = String(
    payload.worksiteType ?? existing.worksiteType ?? "In House"
  );
  const bundleMode = String(
    payload.bundleMode ?? existing.bundleMode ?? "Manual"
  );

  const mergedPayload = {
    lots: payload.lots !== undefined ? payload.lots : existing.lots,
    bundles: payload.bundles !== undefined ? payload.bundles : existing.bundles,
    sizeDetails:
      payload.sizeDetails !== undefined
        ? payload.sizeDetails
        : existing.sizeDetails || [],
    lotNo: payload.lotNo !== undefined ? payload.lotNo : existing.lotNo,
    productSku:
      payload.productSku !== undefined
        ? payload.productSku
        : existing.productSku,
    bundleCount: payload.bundleCount,
    returnQty: payload.returnQty,
    shortQty: payload.shortQty,
    totalAmount: payload.totalAmount,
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
  const cuttingOrderStatus =
    payload.cuttingOrderStatus !== undefined
      ? String(payload.cuttingOrderStatus || "Open").trim() || "Open"
      : existing.cuttingOrderStatus || "Open";
  const jobWorkDispatches =
    payload.jobWorkDispatches !== undefined
      ? Array.isArray(payload.jobWorkDispatches)
        ? payload.jobWorkDispatches
        : []
      : Array.isArray(existing.jobWorkDispatches)
        ? existing.jobWorkDispatches
        : [];

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "CuttingReturn"
     SET "cprNo" = $3,
         "returnDate" = $4,
         "worksiteType" = $5,
         "bundleMode" = $6,
         "lotNo" = $7,
         "productSku" = $8,
         "partyId" = $9,
         "partyName" = $10,
         "partyMobile" = $11,
         "partyAddress" = $12,
         "partyGstin" = $13,
         "lots" = $14::jsonb,
         "bundles" = $15::jsonb,
         "sizeDetails" = $16::jsonb,
         "bundleCount" = $17,
         "returnQty" = $18,
         "shortQty" = $19,
         "totalAmount" = $20,
         "remarks" = $21,
         "preparedBy" = $22,
         "checkedBy" = $23,
         "cuttingOrderStatus" = $24,
         "jobWorkDispatches" = $25::jsonb,
         "updatedAt" = NOW()
     WHERE "id" = $1 AND "userId" = $2
     RETURNING ${CPR_SELECT_COLS}`,
    id,
    userId,
    cprNo,
    returnDate,
    worksiteType,
    bundleMode,
    summary.lotNo,
    summary.productSku,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGstin,
    JSON.stringify(summary.lots),
    JSON.stringify(summary.bundles),
    JSON.stringify(summary.sizeDetails),
    summary.bundleCount,
    summary.returnQty,
    summary.shortQty,
    summary.totalAmount,
    remarks,
    preparedBy,
    checkedBy,
    cuttingOrderStatus,
    JSON.stringify(jobWorkDispatches)
  );

  if (payload.cuttingOrderStatus !== undefined) {
    const lotList = [
      ...new Set(
        [
          ...(Array.isArray(summary.lots)
            ? summary.lots.map((l) => String(l.lotNo || "").trim())
            : []),
          ...String(summary.lotNo || "")
            .split(",")
            .map((s) => s.trim()),
        ].filter(Boolean)
      ),
    ];
    for (const ln of lotList) {
      try {
        await prisma.$executeRawUnsafe(
          `UPDATE "CuttingOrder" SET "status" = $1, "updatedAt" = NOW() WHERE "userId" = $2 AND "lotNo" = $3`,
          cuttingOrderStatus,
          userId,
          ln
        );
      } catch {
        // Ignore if CuttingOrder table/row does not exist
      }
    }
  }

  return rows[0];
};

export const deleteCuttingReturnRepo = async (userId, id) => {
  await ensureCuttingReturnTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "CuttingReturn" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!rows || rows.length === 0) {
    const err = new Error("Cutting Return record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deleted: true };
};
