import crypto from "crypto";
import * as XLSX from "xlsx";
import prisma from "../config/prisma.js";
import { getMarketPlaceAllInfoListRepo } from "./webstore.repository.js";

let tableEnsured = false;

async function ensureUploadMappingTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "UploadMapping" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "webstoreId" TEXT NOT NULL,
      "channelName" TEXT NOT NULL,
      "webStore" TEXT NOT NULL,
      "marketplaceSubSku" TEXT NOT NULL,
      "productSkus" TEXT NOT NULL,
      "quantity" INTEGER NOT NULL DEFAULT 1,
      "isCombo" BOOLEAN NOT NULL DEFAULT false,
      "addDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "salesRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "wrongOrDefectiveReturnPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'Live',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UploadMapping_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "UploadMapping_userId_webstoreId_marketplaceSubSku_key"
    ON "UploadMapping" ("userId", "webstoreId", "marketplaceSubSku")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "UploadMapping_userId_idx" ON "UploadMapping" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "UploadMapping_webstoreId_idx" ON "UploadMapping" ("webstoreId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "UploadMapping_marketplaceSubSku_idx" ON "UploadMapping" ("marketplaceSubSku")
  `);
  tableEnsured = true;
}

async function getOwnedWebstore(userId, webstoreId) {
  const id = String(webstoreId || "").trim();
  if (!id) {
    const err = new Error("Webstore is required.");
    err.statusCode = 400;
    throw err;
  }
  const store = await prisma.webstore.findFirst({
    where: { id, userId },
    select: {
      id: true,
      marketplaceName: true,
      storeName: true,
      marketplaceLogo: true,
      marketplaceAvtar: true,
      isActive: true,
    },
  });
  if (!store) {
    const err = new Error("Selected webstore was not found.");
    err.statusCode = 404;
    throw err;
  }
  return store;
}

function formatDateDdMmYyyy(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

function parseBool(val, fallback = false) {
  if (typeof val === "boolean") return val;
  const s = String(val ?? "").trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return fallback;
}

function parseDdMmYyyyOrIso(val) {
  if (!val) return new Date();
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const match = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (match) {
    const d = new Date(`${match[3]}-${match[2]}-${match[1]}T00:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function normalizeRowKeys(row) {
  const map = new Map();
  for (const [k, v] of Object.entries(row || {})) {
    map.set(String(k).trim().toLowerCase().replace(/\s+/g, ""), v);
  }
  return map;
}

function sanitizeManualPayload(payload = {}) {
  const marketplaceSubSku = String(payload.marketplaceSubSku || "").trim();
  const productSkus = String(payload.productSkus || "").trim();
  const rawQty = Number(payload.quantity ?? 1);
  const quantity = Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;
  const isCombo = parseBool(payload.isCombo, false);
  const rawSalesRate = Number(payload.salesRate ?? 0);
  const salesRate = Number.isFinite(rawSalesRate) ? rawSalesRate : 0;
  const rawReturnPrice = Number(payload.wrongOrDefectiveReturnPrice ?? 0);
  const wrongOrDefectiveReturnPrice = Number.isFinite(rawReturnPrice) ? rawReturnPrice : 0;
  const status = String(payload.status || "Live").trim() || "Live";

  if (!marketplaceSubSku) {
    const err = new Error("MarketplaceSubSKU is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!productSkus) {
    const err = new Error("ProductSKUs is required.");
    err.statusCode = 400;
    throw err;
  }
  if (salesRate < 0 || wrongOrDefectiveReturnPrice < 0) {
    const err = new Error("Rates cannot be negative.");
    err.statusCode = 400;
    throw err;
  }

  return {
    marketplaceSubSku,
    productSkus,
    quantity,
    isCombo,
    salesRate,
    wrongOrDefectiveReturnPrice,
    status,
  };
}

export const getUploadMappingStoresRepo = async (userId) => {
  await ensureUploadMappingTable();

  const [stores, counts, allInfos] = await Promise.all([
    prisma.webstore.findMany({
      where: { userId, isActive: true },
      orderBy: [{ code: "asc" }, { storeName: "asc" }],
      select: {
        id: true,
        marketplaceName: true,
        storeName: true,
        marketplaceLogo: true,
        marketplaceAvtar: true,
      },
    }),
    prisma.$queryRawUnsafe(
      `SELECT "webstoreId", COUNT(*)::int AS count
       FROM "UploadMapping"
       WHERE "userId" = $1
       GROUP BY "webstoreId"`,
      userId
    ),
    getMarketPlaceAllInfoListRepo(),
  ]);

  const countMap = new Map(
    (Array.isArray(counts) ? counts : []).map((c) => [c.webstoreId, Number(c.count || 0)])
  );
  const infoByName = new Map(
    (allInfos || []).map((i) => [i.marketplacename.trim().toLowerCase(), i])
  );

  return stores.map((store) => {
    const info = infoByName.get((store.marketplaceName || "").trim().toLowerCase());
    return {
      id: store.id,
      marketplaceName: store.marketplaceName,
      storeName: store.storeName,
      marketplaceLogo: store.marketplaceLogo || info?.logoUrl || null,
      marketplaceAvtar: store.marketplaceAvtar || info?.avtarUrl || null,
      totalListing: countMap.get(store.id) ?? 0,
    };
  });
};

export const getUploadMappingsRepo = async (
  userId,
  { webstoreId, search = "", page = 1, limit = 10 }
) => {
  await ensureUploadMappingTable();
  const store = await getOwnedWebstore(userId, webstoreId);

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const offset = (safePage - 1) * safeLimit;
  const q = String(search || "").trim();

  const whereClause = q
    ? `WHERE "userId" = $1 AND "webstoreId" = $2 AND (
        "marketplaceSubSku" ILIKE $3 OR
        "productSkus" ILIKE $3 OR
        "channelName" ILIKE $3 OR
        "webStore" ILIKE $3 OR
        "status" ILIKE $3
      )`
    : `WHERE "userId" = $1 AND "webstoreId" = $2`;

  const params = q ? [userId, store.id, `%${q}%`] : [userId, store.id];

  const [countRows, records] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total FROM "UploadMapping" ${whereClause}`,
      ...params
    ),
    prisma.$queryRawUnsafe(
      `SELECT * FROM "UploadMapping" ${whereClause}
       ORDER BY "createdAt" DESC, "marketplaceSubSku" ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      ...params,
      safeLimit,
      offset
    ),
  ]);

  const total = Number(countRows?.[0]?.total || 0);
  return {
    records: Array.isArray(records) ? records : [],
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
};

export const getBlankTemplateBufferRepo = async (userId, webstoreId) => {
  const store = await getOwnedWebstore(userId, webstoreId);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([["MarketplaceSubSKU", "ProductSKUs"]]);
  ws["!cols"] = [{ wch: 24 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, ws, "UploadMapping");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return {
    buffer,
    filename: `blank-mapping-${store.storeName.replace(/[^a-zA-Z0-9_-]/g, "_")}.xlsx`,
  };
};

export const getExistingListingsBufferRepo = async (userId, webstoreId) => {
  await ensureUploadMappingTable();
  const store = await getOwnedWebstore(userId, webstoreId);

  const rows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "UploadMapping"
     WHERE "userId" = $1 AND "webstoreId" = $2
     ORDER BY "createdAt" DESC, "marketplaceSubSku" ASC`,
    userId,
    store.id
  );

  const headers = [
    "ChannelName",
    "WebStore",
    "MarketplaceSubSKU",
    "ProductSKUs",
    "Quantity",
    "IsCombo",
    "AddDate",
    "SalesRate",
    "WrongOrDefectiveReturnPrice",
    "Status",
  ];

  const dataRows = (Array.isArray(rows) ? rows : []).map((r) => [
    r.channelName || store.marketplaceName,
    r.webStore || store.storeName,
    r.marketplaceSubSku,
    r.productSkus,
    Number(r.quantity ?? 1),
    r.isCombo ? "True" : "False",
    formatDateDdMmYyyy(r.addDate || r.createdAt),
    Number(r.salesRate ?? 0),
    Number(r.wrongOrDefectiveReturnPrice ?? 0),
    r.status || "Live",
  ]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
  ws["!cols"] = [
    { wch: 16 },
    { wch: 26 },
    { wch: 22 },
    { wch: 24 },
    { wch: 10 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 26 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "ExistingListings");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return {
    buffer,
    filename: `existing-listings-${store.storeName.replace(/[^a-zA-Z0-9_-]/g, "_")}.xlsx`,
  };
};

export const uploadNewMappingsRepo = async (userId, webstoreId, fileBuffer) => {
  await ensureUploadMappingTable();
  const store = await getOwnedWebstore(userId, webstoreId);

  if (!fileBuffer) {
    const err = new Error("Please select an Excel or CSV file to upload.");
    err.statusCode = 400;
    throw err;
  }

  const wb = XLSX.read(fileBuffer, { type: "buffer" });
  const firstSheetName = wb.SheetNames?.[0];
  if (!firstSheetName) {
    const err = new Error("Uploaded file has no sheets.");
    err.statusCode = 400;
    throw err;
  }

  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheetName], { defval: "" });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    const err = new Error("Uploaded file is empty.");
    err.statusCode = 400;
    throw err;
  }

  const firstKeyMap = normalizeRowKeys(rawRows[0]);
  if (!firstKeyMap.has("marketplacesubsku") || !firstKeyMap.has("productskus")) {
    const err = new Error(
      'Invalid template format. Required columns: "MarketplaceSubSKU" and "ProductSKUs".'
    );
    err.statusCode = 400;
    throw err;
  }

  const deduped = new Map();
  let skipped = 0;
  const errors = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNum = i + 2;
    const map = normalizeRowKeys(rawRows[i]);
    const marketplaceSubSku = String(map.get("marketplacesubsku") ?? "").trim();
    const productSkus = String(map.get("productskus") ?? "").trim();

    if (!marketplaceSubSku && !productSkus) {
      skipped++;
      continue;
    }
    if (!marketplaceSubSku || !productSkus) {
      skipped++;
      errors.push(`Row ${rowNum}: Both MarketplaceSubSKU and ProductSKUs are required.`);
      continue;
    }

    const quantity = Math.max(1, Math.floor(Number(map.get("quantity")) || 1));
    const isCombo = parseBool(map.get("iscombo"), false);
    const salesRate = Number.isFinite(Number(map.get("salesrate")))
      ? Math.max(0, Number(map.get("salesrate")))
      : 0;
    const wrongOrDefectiveReturnPrice = Number.isFinite(
      Number(map.get("wrongordefectivereturnprice"))
    )
      ? Math.max(0, Number(map.get("wrongordefectivereturnprice")))
      : 0;
    const status = String(map.get("status") ?? "Live").trim() || "Live";

    deduped.set(marketplaceSubSku.toLowerCase(), {
      id: crypto.randomUUID(),
      marketplaceSubSku,
      productSkus,
      quantity,
      isCombo,
      salesRate,
      wrongOrDefectiveReturnPrice,
      status,
    });
  }

  const items = Array.from(deduped.values());
  if (items.length > 0) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "UploadMapping" (
        "id", "userId", "webstoreId", "channelName", "webStore",
        "marketplaceSubSku", "productSkus", "quantity", "isCombo",
        "addDate", "salesRate", "wrongOrDefectiveReturnPrice", "status",
        "createdAt", "updatedAt"
      )
      SELECT
        t."id", $1, $2, $3, $4,
        t."marketplaceSubSku", t."productSkus", t."quantity", t."isCombo",
        CURRENT_TIMESTAMP, t."salesRate", t."wrongOrDefectiveReturnPrice", t."status",
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM UNNEST(
        $5::text[],
        $6::text[],
        $7::text[],
        $8::int[],
        $9::boolean[],
        $10::double precision[],
        $11::double precision[],
        $12::text[]
      ) AS t(
        "id",
        "marketplaceSubSku",
        "productSkus",
        "quantity",
        "isCombo",
        "salesRate",
        "wrongOrDefectiveReturnPrice",
        "status"
      )
      ON CONFLICT ("userId", "webstoreId", "marketplaceSubSku")
      DO UPDATE SET
        "productSkus" = EXCLUDED."productSkus",
        "channelName" = EXCLUDED."channelName",
        "webStore" = EXCLUDED."webStore",
        "updatedAt" = CURRENT_TIMESTAMP`,
      userId,
      store.id,
      store.marketplaceName,
      store.storeName,
      items.map((x) => x.id),
      items.map((x) => x.marketplaceSubSku),
      items.map((x) => x.productSkus),
      items.map((x) => x.quantity),
      items.map((x) => x.isCombo),
      items.map((x) => x.salesRate),
      items.map((x) => x.wrongOrDefectiveReturnPrice),
      items.map((x) => x.status)
    );
  }

  return {
    totalRows: rawRows.length,
    processed: items.length,
    skipped,
    errors: errors.slice(0, 10),
  };
};

export const uploadSalesRateRepo = async (userId, webstoreId, fileBuffer) => {
  await ensureUploadMappingTable();
  const store = await getOwnedWebstore(userId, webstoreId);

  if (!fileBuffer) {
    const err = new Error("Please select an Excel or CSV file to upload.");
    err.statusCode = 400;
    throw err;
  }

  const wb = XLSX.read(fileBuffer, { type: "buffer" });
  const firstSheetName = wb.SheetNames?.[0];
  if (!firstSheetName) {
    const err = new Error("Uploaded file has no sheets.");
    err.statusCode = 400;
    throw err;
  }

  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheetName], { defval: "" });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    const err = new Error("Uploaded file is empty.");
    err.statusCode = 400;
    throw err;
  }

  const firstKeyMap = normalizeRowKeys(rawRows[0]);
  if (!firstKeyMap.has("marketplacesubsku") || !firstKeyMap.has("salesrate")) {
    const err = new Error(
      'Invalid existing listings format. Required columns: "MarketplaceSubSKU" and "SalesRate".'
    );
    err.statusCode = 400;
    throw err;
  }

  const deduped = new Map();
  let skipped = 0;
  const errors = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNum = i + 2;
    const map = normalizeRowKeys(rawRows[i]);
    const marketplaceSubSku = String(map.get("marketplacesubsku") ?? "").trim();
    if (!marketplaceSubSku) {
      skipped++;
      continue;
    }

    const rawRate = Number(map.get("salesrate"));
    if (!Number.isFinite(rawRate) || rawRate < 0) {
      skipped++;
      errors.push(`Row ${rowNum}: SalesRate must be a valid non-negative number.`);
      continue;
    }

    const rawReturnPrice = Number(map.get("wrongordefectivereturnprice"));
    const wrongOrDefectiveReturnPrice = Number.isFinite(rawReturnPrice) && rawReturnPrice >= 0
      ? rawReturnPrice
      : 0;
    const rawQty = Number(map.get("quantity"));
    const quantity = Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;
    const isCombo = parseBool(map.get("iscombo"), false);
    const status = String(map.get("status") ?? "Live").trim() || "Live";
    const productSkus = String(map.get("productskus") ?? "").trim();
    const addDate = map.has("adddate") && String(map.get("adddate")).trim()
      ? parseDdMmYyyyOrIso(map.get("adddate"))
      : null;

    deduped.set(marketplaceSubSku.toLowerCase(), {
      rowNum,
      id: crypto.randomUUID(),
      marketplaceSubSku,
      productSkus,
      quantity,
      isCombo,
      addDate,
      salesRate: rawRate,
      wrongOrDefectiveReturnPrice,
      status,
    });
  }

  const items = Array.from(deduped.values());
  let updated = 0;

  if (items.length > 0) {
    const updatedRows = await prisma.$queryRawUnsafe(
      `UPDATE "UploadMapping" AS u
       SET "salesRate" = v."salesRate",
           "wrongOrDefectiveReturnPrice" = v."wrongOrDefectiveReturnPrice",
           "quantity" = v."quantity",
           "isCombo" = v."isCombo",
           "status" = v."status",
           "productSkus" = COALESCE(NULLIF(v."productSkus", ''), u."productSkus"),
           "addDate" = COALESCE(v."addDate", u."addDate"),
           "updatedAt" = CURRENT_TIMESTAMP
       FROM UNNEST(
         $3::text[],
         $4::double precision[],
         $5::double precision[],
         $6::int[],
         $7::boolean[],
         $8::text[],
         $9::text[],
         $10::timestamp[]
       ) AS v(
         "marketplaceSubSku",
         "salesRate",
         "wrongOrDefectiveReturnPrice",
         "quantity",
         "isCombo",
         "status",
         "productSkus",
         "addDate"
       )
       WHERE u."userId" = $1
         AND u."webstoreId" = $2
         AND LOWER(TRIM(u."marketplaceSubSku")) = LOWER(TRIM(v."marketplaceSubSku"))
       RETURNING LOWER(TRIM(u."marketplaceSubSku")) AS sku`,
      userId,
      store.id,
      items.map((x) => x.marketplaceSubSku),
      items.map((x) => x.salesRate),
      items.map((x) => x.wrongOrDefectiveReturnPrice),
      items.map((x) => x.quantity),
      items.map((x) => x.isCombo),
      items.map((x) => x.status),
      items.map((x) => x.productSkus),
      items.map((x) => x.addDate)
    );

    const updatedSet = new Set(
      (Array.isArray(updatedRows) ? updatedRows : []).map((r) => r.sku)
    );
    updated += updatedSet.size;

    const toInsert = items.filter(
      (x) => !updatedSet.has(x.marketplaceSubSku.toLowerCase()) && x.productSkus
    );
    const missing = items.filter(
      (x) => !updatedSet.has(x.marketplaceSubSku.toLowerCase()) && !x.productSkus
    );

    if (toInsert.length > 0) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "UploadMapping" (
          "id", "userId", "webstoreId", "channelName", "webStore",
          "marketplaceSubSku", "productSkus", "quantity", "isCombo",
          "addDate", "salesRate", "wrongOrDefectiveReturnPrice", "status",
          "createdAt", "updatedAt"
        )
        SELECT
          v."id", $1, $2, $3, $4,
          v."marketplaceSubSku", v."productSkus", v."quantity", v."isCombo",
          COALESCE(v."addDate", CURRENT_TIMESTAMP), v."salesRate", v."wrongOrDefectiveReturnPrice", v."status",
          CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM UNNEST(
          $5::text[],
          $6::text[],
          $7::text[],
          $8::int[],
          $9::boolean[],
          $10::timestamp[],
          $11::double precision[],
          $12::double precision[],
          $13::text[]
        ) AS v(
          "id",
          "marketplaceSubSku",
          "productSkus",
          "quantity",
          "isCombo",
          "addDate",
          "salesRate",
          "wrongOrDefectiveReturnPrice",
          "status"
        )
        ON CONFLICT ("userId", "webstoreId", "marketplaceSubSku") DO NOTHING`,
        userId,
        store.id,
        store.marketplaceName,
        store.storeName,
        toInsert.map((x) => x.id),
        toInsert.map((x) => x.marketplaceSubSku),
        toInsert.map((x) => x.productSkus),
        toInsert.map((x) => x.quantity),
        toInsert.map((x) => x.isCombo),
        toInsert.map((x) => x.addDate),
        toInsert.map((x) => x.salesRate),
        toInsert.map((x) => x.wrongOrDefectiveReturnPrice),
        toInsert.map((x) => x.status)
      );
      updated += toInsert.length;
    }

    for (const m of missing) {
      skipped++;
      errors.push(`Row ${m.rowNum}: "${m.marketplaceSubSku}" not found in existing mappings.`);
    }
  }

  return {
    totalRows: rawRows.length,
    updated,
    skipped,
    errors: errors.slice(0, 10),
  };
};

export const createUploadMappingRepo = async (userId, payload) => {
  await ensureUploadMappingTable();
  const store = await getOwnedWebstore(userId, payload?.webstoreId);
  const data = sanitizeManualPayload(payload);

  const duplicate = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "UploadMapping"
     WHERE "userId" = $1 AND "webstoreId" = $2 AND LOWER(TRIM("marketplaceSubSku")) = LOWER(TRIM($3))
     LIMIT 1`,
    userId,
    store.id,
    data.marketplaceSubSku
  );
  if (Array.isArray(duplicate) && duplicate.length > 0) {
    const err = new Error(
      `MarketplaceSubSKU "${data.marketplaceSubSku}" already exists for ${store.storeName}.`
    );
    err.statusCode = 409;
    throw err;
  }

  const id = crypto.randomUUID();
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "UploadMapping" (
      "id", "userId", "webstoreId", "channelName", "webStore",
      "marketplaceSubSku", "productSkus", "quantity", "isCombo",
      "addDate", "salesRate", "wrongOrDefectiveReturnPrice", "status",
      "createdAt", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, $10, $11, $12, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING *`,
    id,
    userId,
    store.id,
    store.marketplaceName,
    store.storeName,
    data.marketplaceSubSku,
    data.productSkus,
    data.quantity,
    data.isCombo,
    data.salesRate,
    data.wrongOrDefectiveReturnPrice,
    data.status
  );
  return rows[0];
};

export const updateUploadMappingRepo = async (userId, id, payload) => {
  await ensureUploadMappingTable();
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "UploadMapping" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existingRows) || existingRows.length === 0) {
    const err = new Error("Mapping record not found.");
    err.statusCode = 404;
    throw err;
  }
  const existing = existingRows[0];
  const data = sanitizeManualPayload(payload);

  const duplicate = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "UploadMapping"
     WHERE "userId" = $1 AND "webstoreId" = $2 AND "id" <> $3
       AND LOWER(TRIM("marketplaceSubSku")) = LOWER(TRIM($4))
     LIMIT 1`,
    userId,
    existing.webstoreId,
    id,
    data.marketplaceSubSku
  );
  if (Array.isArray(duplicate) && duplicate.length > 0) {
    const err = new Error(
      `MarketplaceSubSKU "${data.marketplaceSubSku}" already exists for ${existing.webStore}.`
    );
    err.statusCode = 409;
    throw err;
  }

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "UploadMapping"
     SET "marketplaceSubSku" = $3,
         "productSkus" = $4,
         "quantity" = $5,
         "isCombo" = $6,
         "salesRate" = $7,
         "wrongOrDefectiveReturnPrice" = $8,
         "status" = $9,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING *`,
    id,
    userId,
    data.marketplaceSubSku,
    data.productSkus,
    data.quantity,
    data.isCombo,
    data.salesRate,
    data.wrongOrDefectiveReturnPrice,
    data.status
  );
  return rows[0];
};

export const deleteUploadMappingRepo = async (userId, id) => {
  await ensureUploadMappingTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "UploadMapping" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error("Mapping record not found.");
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
};
