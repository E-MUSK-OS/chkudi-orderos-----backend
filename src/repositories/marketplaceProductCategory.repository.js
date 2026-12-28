import crypto from "crypto";
import prisma from "../config/prisma.js";
import { getMarketPlaceAllInfoListRepo } from "./webstore.repository.js";

let tableEnsured = false;

async function ensureMarketplaceProductCategoryTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MarketplaceProductCategory" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "marketplaceName" TEXT NOT NULL,
      "marketplaceCategoryName" TEXT NOT NULL,
      "productCategory" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MarketplaceProductCategory_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplaceProductCategory_userId_idx"
    ON "MarketplaceProductCategory" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MarketplaceProductCategory_userId_marketplace_idx"
    ON "MarketplaceProductCategory" ("userId", "marketplaceName")
  `);
  tableEnsured = true;
}

function sanitizePayload(payload = {}) {
  return {
    marketplaceName: String(payload.marketplaceName || "").trim(),
    marketplaceCategoryName: String(payload.marketplaceCategoryName || "").trim(),
    productCategory: String(payload.productCategory || "").trim(),
  };
}

function attachMarketplaceMedia(record, infoByName) {
  if (!record) return record;
  const info = infoByName.get((record.marketplaceName || "").trim().toLowerCase()) || null;
  return {
    ...record,
    marketplaceLogo: info?.logoUrl || null,
    marketplaceAvtar: info?.avtarUrl || null,
  };
}

function validateFields({ marketplaceName, marketplaceCategoryName, productCategory }) {
  if (!marketplaceName) {
    const err = new Error("Marketplace is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!marketplaceCategoryName) {
    const err = new Error("Marketplace Category is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!productCategory) {
    const err = new Error("Master Product Category is required.");
    err.statusCode = 400;
    throw err;
  }
}

export const getMarketplaceProductCategoriesRepo = async (userId, marketplaceName = "") => {
  await ensureMarketplaceProductCategoryTable();

  const trimmedMarketplace = String(marketplaceName || "").trim();

  const [records, allInfoList, dropdownSubCategories, productSubCategories] = await Promise.all([
    trimmedMarketplace
      ? prisma.$queryRawUnsafe(
          `SELECT * FROM "MarketplaceProductCategory"
           WHERE "userId" = $1 AND LOWER(TRIM("marketplaceName")) = LOWER(TRIM($2))
           ORDER BY "createdAt" DESC`,
          userId,
          trimmedMarketplace
        )
      : prisma.$queryRawUnsafe(
          `SELECT * FROM "MarketplaceProductCategory"
           WHERE "userId" = $1
           ORDER BY "createdAt" DESC`,
          userId
        ),
    getMarketPlaceAllInfoListRepo(),
    prisma.dropdownOption.findMany({
      where: {
        userId,
        field: { in: ["subcategory", "productsubcategory"], mode: "insensitive" },
        isActive: true,
      },
      select: { value: true },
      orderBy: { value: "asc" },
    }),
    prisma.product.findMany({
      where: { userId, subCategory: { not: null } },
      select: { subCategory: true },
      distinct: ["subCategory"],
    }),
  ]);

  const infoByName = new Map();
  for (const info of allInfoList || []) {
    if (info?.marketplacename) {
      infoByName.set(info.marketplacename.trim().toLowerCase(), info);
    }
  }

  const subCatSet = new Set();
  for (const opt of dropdownSubCategories || []) {
    const val = opt?.value?.trim();
    if (val) subCatSet.add(val);
  }
  for (const p of productSubCategories || []) {
    const val = p?.subCategory?.trim();
    if (val) subCatSet.add(val);
  }

  const marketplaces = (allInfoList || [])
    .map((m) => m.marketplacename?.trim())
    .filter(Boolean);

  return {
    records: (Array.isArray(records) ? records : []).map((r) =>
      attachMarketplaceMedia(r, infoByName)
    ),
    marketplaces,
    marketplaceInfos: allInfoList || [],
    subCategories: Array.from(subCatSet).sort((a, b) => a.localeCompare(b)),
  };
};

export const createMarketplaceProductCategoryRepo = async (userId, payload) => {
  await ensureMarketplaceProductCategoryTable();
  const data = sanitizePayload(payload);
  validateFields(data);

  const duplicate = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "MarketplaceProductCategory"
     WHERE "userId" = $1
       AND LOWER(TRIM("marketplaceName")) = LOWER(TRIM($2))
       AND LOWER(TRIM("marketplaceCategoryName")) = LOWER(TRIM($3))
     LIMIT 1`,
    userId,
    data.marketplaceName,
    data.marketplaceCategoryName
  );
  if (Array.isArray(duplicate) && duplicate.length > 0) {
    const err = new Error(
      `"${data.marketplaceCategoryName}" is already mapped for ${data.marketplaceName}.`
    );
    err.statusCode = 409;
    throw err;
  }

  const id = crypto.randomUUID();
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "MarketplaceProductCategory" (
      "id", "userId", "marketplaceName", "marketplaceCategoryName", "productCategory", "createdAt", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING *`,
    id,
    userId,
    data.marketplaceName,
    data.marketplaceCategoryName,
    data.productCategory
  );

  const allInfoList = await getMarketPlaceAllInfoListRepo();
  const infoByName = new Map(
    (allInfoList || []).map((info) => [info.marketplacename.trim().toLowerCase(), info])
  );
  return attachMarketplaceMedia(rows[0], infoByName);
};

export const updateMarketplaceProductCategoryRepo = async (userId, id, payload) => {
  await ensureMarketplaceProductCategoryTable();
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "MarketplaceProductCategory" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existingRows) || existingRows.length === 0) {
    const err = new Error("Marketplace product category mapping not found.");
    err.statusCode = 404;
    throw err;
  }

  const data = sanitizePayload(payload);
  validateFields(data);

  const duplicate = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "MarketplaceProductCategory"
     WHERE "userId" = $1
       AND "id" <> $2
       AND LOWER(TRIM("marketplaceName")) = LOWER(TRIM($3))
       AND LOWER(TRIM("marketplaceCategoryName")) = LOWER(TRIM($4))
     LIMIT 1`,
    userId,
    id,
    data.marketplaceName,
    data.marketplaceCategoryName
  );
  if (Array.isArray(duplicate) && duplicate.length > 0) {
    const err = new Error(
      `"${data.marketplaceCategoryName}" is already mapped for ${data.marketplaceName}.`
    );
    err.statusCode = 409;
    throw err;
  }

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "MarketplaceProductCategory"
     SET "marketplaceName" = $3,
         "marketplaceCategoryName" = $4,
         "productCategory" = $5,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING *`,
    id,
    userId,
    data.marketplaceName,
    data.marketplaceCategoryName,
    data.productCategory
  );

  const allInfoList = await getMarketPlaceAllInfoListRepo();
  const infoByName = new Map(
    (allInfoList || []).map((info) => [info.marketplacename.trim().toLowerCase(), info])
  );
  return attachMarketplaceMedia(rows[0], infoByName);
};

export const deleteMarketplaceProductCategoryRepo = async (userId, id) => {
  await ensureMarketplaceProductCategoryTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "MarketplaceProductCategory" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error("Marketplace product category mapping not found.");
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
};
