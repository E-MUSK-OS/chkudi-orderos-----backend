import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensureMarketPlaceAllInfoSeededRepo } from "./webstore.repository.js";

export const DICTIONARY_TYPES = [
  "PINCODE_STATE",
  "MARKETPLACE_PREFIX",
  "AMAZON_PAYMENT_DESC",
  "MARKETPLACE_COMMISSION_PARTICULAR",
  "OC_MARKETPLACE_STATE",
  "CATEGORY_HSN",
];

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];

export const DEFAULT_MARKETPLACES = [
  "Amazon",
  "Shopclues",
  "EBay",
  "Paytm",
  "Flipkart",
  "Snapdeal",
  "Amazon-FBA",
  "Voonik",
  "Craftsvilla",
  "Indiarush",
  "Limeroad",
  "Jabong",
  "Mirraw",
  "Rediff",
  "Flipkart Advantage",
  "Snapdeal Plus",
  "Zipker",
  "Kraftly",
  "Fashion And You",
  "Meesho",
  "Myntra",
  "Ajio",
];

export const AMAZON_FEE_TYPES = [
  "Marketplace Fees (Commission)",
  "Shipping Charge",
  "PG Charge",
  "Other Charge",
  "Fullfillment Charge",
  "Tax Amount",
];

let tableEnsured = false;

async function ensureDictionaryTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "DictionaryEntry" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "type" TEXT NOT NULL,
      "key1" TEXT NOT NULL,
      "value1" TEXT NOT NULL,
      "value2" TEXT,
      "numericValue" DOUBLE PRECISION DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "DictionaryEntry_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "DictionaryEntry_userId_type_idx" ON "DictionaryEntry" ("userId", "type")
  `);
  tableEnsured = true;
}

export const getDictionaryDataRepo = async (userId) => {
  await ensureDictionaryTable();

  const [entries, marketplaceInfos] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT "id", "userId", "type", "key1", "value1", "value2", "numericValue", "createdAt", "updatedAt"
       FROM "DictionaryEntry"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      userId
    ),
    ensureMarketPlaceAllInfoSeededRepo().then(() =>
      prisma.marketPlaceAllInfo.findMany({
        select: { marketplacename: true },
        orderBy: [{ displayOrder: "asc" }, { marketplacename: "asc" }],
      })
    ),
  ]);

  const marketplaceSet = new Set();
  for (const marketplaceInfo of marketplaceInfos) {
    if (marketplaceInfo.marketplacename && marketplaceInfo.marketplacename.trim()) {
      marketplaceSet.add(marketplaceInfo.marketplacename.trim());
    }
  }

  return {
    entries: Array.isArray(entries) ? entries : [],
    states: INDIAN_STATES,
    marketplaces: Array.from(marketplaceSet),
    amazonFeeTypes: AMAZON_FEE_TYPES,
  };
};

export const createDictionaryEntryRepo = async (userId, payload) => {
  await ensureDictionaryTable();

  const { type, key1, value1, value2 = null, numericValue = 0 } = payload;

  if (!DICTIONARY_TYPES.includes(type)) {
    const err = new Error(`Invalid dictionary type: ${type}`);
    err.statusCode = 400;
    throw err;
  }
  const cleanKey1 = String(key1 || "").trim();
  const cleanValue1 = String(value1 || "").trim();
  if (!cleanKey1 || !cleanValue1) {
    const err = new Error("Please fill in all required fields.");
    err.statusCode = 400;
    throw err;
  }
  if (type === "PINCODE_STATE" && !/^\d{6}$/.test(cleanKey1)) {
    const err = new Error("Pincode must contain exactly 6 digits.");
    err.statusCode = 400;
    throw err;
  }

  const cleanValue2 = value2 ? String(value2).trim() : null;
  const numVal = Number(numericValue) || 0;

  const existing =
    type === "MARKETPLACE_COMMISSION_PARTICULAR" || type === "MARKETPLACE_PREFIX"
      ? await prisma.$queryRawUnsafe(
          `SELECT * FROM "DictionaryEntry"
           WHERE "userId" = $1 AND "type" = $2 AND LOWER("key1") = LOWER($3) AND LOWER("value1") = LOWER($4)
           LIMIT 1`,
          userId,
          type,
          cleanKey1,
          cleanValue1
        )
      : await prisma.$queryRawUnsafe(
          `SELECT * FROM "DictionaryEntry"
           WHERE "userId" = $1 AND "type" = $2 AND LOWER("key1") = LOWER($3)
           LIMIT 1`,
          userId,
          type,
          cleanKey1
        );

  if (Array.isArray(existing) && existing.length > 0) {
    const id = existing[0].id;
    await prisma.$executeRawUnsafe(
      `UPDATE "DictionaryEntry"
       SET "key1" = $1, "value1" = $2, "value2" = $3, "numericValue" = $4, "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $5 AND "userId" = $6`,
      cleanKey1,
      cleanValue1,
      cleanValue2,
      numVal,
      id,
      userId
    );
    const updated = await prisma.$queryRawUnsafe(
      `SELECT * FROM "DictionaryEntry" WHERE "id" = $1`,
      id
    );
    return updated[0];
  }

  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "DictionaryEntry" ("id", "userId", "type", "key1", "value1", "value2", "numericValue", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    id,
    userId,
    type,
    cleanKey1,
    cleanValue1,
    cleanValue2,
    numVal
  );

  const inserted = await prisma.$queryRawUnsafe(
    `SELECT * FROM "DictionaryEntry" WHERE "id" = $1`,
    id
  );
  return inserted[0];
};

export const deleteDictionaryEntryRepo = async (userId, id) => {
  await ensureDictionaryTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "DictionaryEntry" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Dictionary entry not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "DictionaryEntry" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
