import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureSetMakingTables() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SetMaking" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "batchId" TEXT NOT NULL,
      "setDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "productId" TEXT,
      "productSku" TEXT NOT NULL DEFAULT '',
      "marketplace" TEXT NOT NULL DEFAULT '',
      "companyName" TEXT NOT NULL DEFAULT '',
      "brand" TEXT NOT NULL DEFAULT '',
      "childProducts" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "sizes" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "setQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "stockInQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SetMaking_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "SetMaking_userId_idx" ON "SetMaking" ("userId")`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SetMakingStockInLog" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "mode" TEXT NOT NULL DEFAULT 'Accept',
      "productSku" TEXT NOT NULL DEFAULT '',
      "size" TEXT NOT NULL DEFAULT '',
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "allocations" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SetMakingStockInLog_pkey" PRIMARY KEY ("id")
    )
  `);
  tableEnsured = true;
}

const SM_COLS = `
  "id", "userId", "batchId", "setDate", "productId", "productSku",
  "marketplace", "companyName", "brand", "childProducts", "sizes",
  "setQty", "stockInQty", "remarks", "preparedBy", "status",
  "createdAt", "updatedAt"
`;

const safeNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const cleanText = (v) => String(v ?? "").trim();

async function fetchProductsForSetMaking(userId) {
  try {
    const products = await prisma.product.findMany({
      where: { userId },
      select: {
        id: true,
        masterSku: true,
        sku: true,
        productName: true,
        brand: true,
        category: true,
        imageUrl: true,
        imgfileurl: true,
        variants: {
          select: {
            id: true,
            variantSku: true,
            imageUrl: true,
            imgfileurl: true,
            attributes: {
              select: {
                attributeValue: true,
                productAttribute: { select: { attributeName: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return (Array.isArray(products) ? products : []).map((p) => {
      const sizes = new Set();
      const childSkus = [];
      for (const v of Array.isArray(p.variants) ? p.variants : []) {
        if (v.variantSku) childSkus.push(v.variantSku);
        for (const a of Array.isArray(v.attributes) ? v.attributes : []) {
          const name = String(a.productAttribute?.attributeName || "").trim().toLowerCase();
          if (name === "size" && a.attributeValue) sizes.add(String(a.attributeValue).trim());
        }
      }
      return {
        id: p.id,
        sku: cleanText(p.masterSku || p.sku || p.productName),
        name: cleanText(p.productName || p.masterSku || p.sku),
        brand: cleanText(p.brand),
        category: cleanText(p.category),
        imageUrl: p.imageUrl || p.imgfileurl || null,
        sizes: Array.from(sizes),
        childSkus,
      };
    });
  } catch {
    return [];
  }
}

async function fetchDefaultCompanyName(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "companyName", "legalName" FROM "Company" WHERE "userId" = $1 ORDER BY "isDefault" DESC, "createdAt" ASC LIMIT 1`,
      userId
    );
    if (Array.isArray(rows) && rows[0]) {
      return cleanText(rows[0].companyName || rows[0].legalName);
    }
    return "";
  } catch {
    return "";
  }
}

async function fetchPreparedBy(userId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
      userId
    );
    if (Array.isArray(rows) && rows[0]) {
      return cleanText(rows[0].fullName || rows[0].username || rows[0].email);
    }
    return "";
  } catch {
    return "";
  }
}

function buildStockInSummary(records) {
  const grouped = new Map();
  for (const rec of records) {
    const sizes = Array.isArray(rec.sizes) ? rec.sizes : [];
    for (const row of sizes) {
      const sz = cleanText(row?.size) || "-";
      const setQty = safeNumber(row?.setQty);
      const stockInQty = safeNumber(row?.stockInQty);
      const key = `${cleanText(rec.marketplace)}::${cleanText(rec.companyName)}::${cleanText(rec.brand)}::${cleanText(rec.productSku)}::${sz}`;
      const existing = grouped.get(key) || {
        key,
        marketplace: cleanText(rec.marketplace) || "Direct",
        companyName: cleanText(rec.companyName) || "-",
        brand: cleanText(rec.brand) || "-",
        productSku: cleanText(rec.productSku),
        size: sz,
        setQty: 0,
        preStockInQty: 0,
        pendingQty: 0,
      };
      existing.setQty += setQty;
      existing.preStockInQty += stockInQty;
      existing.pendingQty = Math.max(0, existing.setQty - existing.preStockInQty);
      grouped.set(key, existing);
    }
  }
  return Array.from(grouped.values()).sort((a, b) =>
    a.productSku.localeCompare(b.productSku) || a.size.localeCompare(b.size)
  );
}

export async function getSetMakingsRepo(userId) {
  await ensureSetMakingTables();
  const [records, products, companyName, preparedBy] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${SM_COLS} FROM "SetMaking" WHERE "userId" = $1 ORDER BY "setDate" DESC, "createdAt" DESC`,
      userId
    ),
    fetchProductsForSetMaking(userId),
    fetchDefaultCompanyName(userId),
    fetchPreparedBy(userId),
  ]);
  const list = Array.isArray(records) ? records : [];
  return {
    records: list,
    products,
    stockInRows: buildStockInSummary(list),
    defaultCompanyName: companyName,
    preparedBy,
  };
}

function normalizeRecordData(payload, defaultCompanyName, defaultPreparedBy) {
  const sizes = (Array.isArray(payload.sizes) ? payload.sizes : [])
    .map((s) => ({
      size: cleanText(s?.size) || "-",
      setQty: safeNumber(s?.setQty),
      stockInQty: Math.min(safeNumber(s?.setQty), safeNumber(s?.stockInQty)),
    }))
    .filter((s) => s.size && s.setQty > 0);

  const childProducts = (Array.isArray(payload.childProducts) ? payload.childProducts : [])
    .map((c) => cleanText(c))
    .filter(Boolean);

  const setQty = sizes.reduce((sum, s) => sum + s.setQty, 0);
  const stockInQty = sizes.reduce((sum, s) => sum + s.stockInQty, 0);
  const status =
    cleanText(payload.status) === "Dispatched"
      ? "Dispatched"
      : setQty > 0 && stockInQty >= setQty
        ? "Completed"
        : stockInQty > 0
          ? "Partial"
          : "Pending";

  const parsedDate = payload.setDate ? new Date(payload.setDate) : new Date();
  const setDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  return {
    batchId: cleanText(payload.batchId) || String(Date.now()),
    setDate,
    productId: cleanText(payload.productId) || null,
    productSku: cleanText(payload.productSku),
    marketplace: cleanText(payload.marketplace) || "Amazon",
    companyName: cleanText(payload.companyName) || defaultCompanyName || "-",
    brand: cleanText(payload.brand),
    childProducts,
    sizes,
    setQty,
    stockInQty,
    remarks: cleanText(payload.remarks),
    preparedBy: cleanText(payload.preparedBy) || defaultPreparedBy,
    status,
  };
}

export async function createSetMakingRepo(userId, payload = {}) {
  await ensureSetMakingTables();
  const [companyName, preparedBy] = await Promise.all([
    fetchDefaultCompanyName(userId),
    fetchPreparedBy(userId),
  ]);
  const data = normalizeRecordData(payload, companyName, preparedBy);
  if (!data.productSku) {
    const err = new Error("Select a product (Set SKU) before saving.");
    err.statusCode = 400;
    throw err;
  }
  if (!data.sizes.length) {
    const err = new Error("Add at least one size with Set Qty greater than 0.");
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO "SetMaking" (
      "id", "userId", "batchId", "setDate", "productId", "productSku",
      "marketplace", "companyName", "brand", "childProducts", "sizes",
      "setQty", "stockInQty", "remarks", "preparedBy", "status",
      "createdAt", "updatedAt"
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    RETURNING ${SM_COLS}`,
    id,
    userId,
    data.batchId,
    data.setDate,
    data.productId,
    data.productSku,
    data.marketplace,
    data.companyName,
    data.brand,
    JSON.stringify(data.childProducts),
    JSON.stringify(data.sizes),
    data.setQty,
    data.stockInQty,
    data.remarks,
    data.preparedBy,
    data.status
  );
  return inserted[0];
}

export async function updateSetMakingRepo(userId, id, payload = {}) {
  await ensureSetMakingTables();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT ${SM_COLS} FROM "SetMaking" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || !existing.length) {
    const err = new Error("Set Making batch not found.");
    err.statusCode = 404;
    throw err;
  }
  const current = existing[0];
  const merged = { ...current, ...payload };
  const data = normalizeRecordData(merged, current.companyName, current.preparedBy);
  if (!data.sizes.length) {
    const err = new Error("Add at least one size with Set Qty greater than 0.");
    err.statusCode = 400;
    throw err;
  }
  const updated = await prisma.$queryRawUnsafe(
    `UPDATE "SetMaking"
     SET "setDate"=$3, "productId"=$4, "productSku"=$5, "marketplace"=$6, "companyName"=$7,
         "brand"=$8, "childProducts"=$9::jsonb, "sizes"=$10::jsonb, "setQty"=$11, "stockInQty"=$12,
         "remarks"=$13, "preparedBy"=$14, "status"=$15, "updatedAt"=CURRENT_TIMESTAMP
     WHERE "id"=$1 AND "userId"=$2
     RETURNING ${SM_COLS}`,
    id,
    userId,
    data.setDate,
    data.productId,
    data.productSku,
    data.marketplace,
    data.companyName,
    data.brand,
    JSON.stringify(data.childProducts),
    JSON.stringify(data.sizes),
    data.setQty,
    data.stockInQty,
    data.remarks,
    data.preparedBy,
    data.status
  );
  return updated[0];
}

export async function deleteSetMakingRepo(userId, id) {
  await ensureSetMakingTables();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM "SetMaking" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(deleted) || !deleted.length) {
    const err = new Error("Set Making batch not found.");
    err.statusCode = 404;
    throw err;
  }
  return { deletedId: deleted[0].id };
}

export async function submitSetMakingStockInRepo(userId, payload = {}) {
  await ensureSetMakingTables();
  const mode = cleanText(payload.mode) === "Remove" ? "Remove" : "Accept";
  const entries = (Array.isArray(payload.entries) ? payload.entries : [])
    .map((e) => ({
      productSku: cleanText(e?.productSku),
      size: cleanText(e?.size),
      qty: safeNumber(e?.qty),
    }))
    .filter((e) => e.productSku && e.size && e.qty > 0);

  if (!entries.length) {
    const err = new Error("Enter at least one Stock In quantity before submitting.");
    err.statusCode = 400;
    throw err;
  }

  const allBatches = await prisma.$queryRawUnsafe(
    `SELECT ${SM_COLS} FROM "SetMaking" WHERE "userId" = $1 ORDER BY "setDate" ASC, "createdAt" ASC`,
    userId
  );
  const batches = Array.isArray(allBatches) ? allBatches : [];
  const modifiedBatchIds = new Set();

  for (const entry of entries) {
    let remaining = entry.qty;
    const allocations = [];
    const ordered = mode === "Remove" ? [...batches].reverse() : batches;

    for (const batch of ordered) {
      if (remaining <= 0) break;
      if (cleanText(batch.productSku).toLowerCase() !== entry.productSku.toLowerCase()) continue;
      const sizes = Array.isArray(batch.sizes) ? batch.sizes : [];
      const sizeIndex = sizes.findIndex(
        (s) => cleanText(s?.size).toLowerCase() === entry.size.toLowerCase()
      );
      if (sizeIndex === -1) continue;

      const row = sizes[sizeIndex];
      const setQty = safeNumber(row.setQty);
      const curStockIn = safeNumber(row.stockInQty);

      if (mode === "Accept") {
        const available = Math.max(0, setQty - curStockIn);
        if (available <= 0) continue;
        const delta = Math.min(available, remaining);
        sizes[sizeIndex] = { ...row, stockInQty: curStockIn + delta };
        remaining -= delta;
        allocations.push({ batchId: batch.batchId, delta });
        modifiedBatchIds.add(batch.id);
      } else {
        if (curStockIn <= 0) continue;
        const delta = Math.min(curStockIn, remaining);
        sizes[sizeIndex] = { ...row, stockInQty: curStockIn - delta };
        remaining -= delta;
        allocations.push({ batchId: batch.batchId, delta: -delta });
        modifiedBatchIds.add(batch.id);
      }
      batch.sizes = sizes;
    }

    if (allocations.length) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "SetMakingStockInLog" ("id", "userId", "mode", "productSku", "size", "qty", "allocations", "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, CURRENT_TIMESTAMP)`,
        crypto.randomUUID(),
        userId,
        mode,
        entry.productSku,
        entry.size,
        entry.qty - remaining,
        JSON.stringify(allocations)
      );
    }
  }

  for (const batch of batches) {
    if (!modifiedBatchIds.has(batch.id)) continue;
    const sizes = Array.isArray(batch.sizes) ? batch.sizes : [];
    const setQty = sizes.reduce((sum, s) => sum + safeNumber(s?.setQty), 0);
    const stockInQty = sizes.reduce((sum, s) => sum + safeNumber(s?.stockInQty), 0);
    const status = setQty > 0 && stockInQty >= setQty ? "Completed" : stockInQty > 0 ? "Partial" : "Pending";
    await prisma.$executeRawUnsafe(
      `UPDATE "SetMaking" SET "sizes"=$3::jsonb, "setQty"=$4, "stockInQty"=$5, "status"=$6, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=$1 AND "userId"=$2`,
      batch.id,
      userId,
      JSON.stringify(sizes),
      setQty,
      stockInQty,
      status
    );
  }

  return getSetMakingsRepo(userId);
}
