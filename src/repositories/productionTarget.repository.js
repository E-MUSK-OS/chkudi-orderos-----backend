import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureProductionTargetTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ProductionTarget" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "masterSku" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL,
      "color" TEXT NOT NULL DEFAULT '',
      "category" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT,
      "sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalQty" INTEGER NOT NULL DEFAULT 0,
      "isUrgent" BOOLEAN NOT NULL DEFAULT false,
      "status" TEXT NOT NULL DEFAULT 'In Progress',
      "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expCompletionDate" TIMESTAMP(3),
      "partyId" TEXT,
      "partyName" TEXT,
      "soRefNo" TEXT,
      "refPartySku" TEXT,
      "preparedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ProductionTarget_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ProductionTarget_userId_idx" ON "ProductionTarget" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ProductionTarget_lotNo_idx" ON "ProductionTarget" ("userId", "lotNo")
  `);
  tableEnsured = true;
}

function formatLotNo(seq) {
  return `LT${String(seq).padStart(5, "0")}`;
}

async function getNextLotNoForUser(userId) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "lotNo" FROM "ProductionTarget" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const match = String(r.lotNo || "").match(/^LT(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return formatLotNo(maxSeq + 1);
}

function buildSkuOptionsFromProducts(products = []) {
  const optionsMap = new Map();

  for (const p of products) {
    const masterSku = String(p.masterSku || p.sku || "").trim();
    if (!masterSku) continue;
    const category = String(p.category || "").trim();
    const fallbackImg = p.imageUrl || p.imgfileurl || null;
    const fallbackSizes = String(p.sizeList || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const variants = Array.isArray(p.variants) ? p.variants : [];
    if (variants.length > 0) {
      for (const v of variants) {
        const attrs = Array.isArray(v.attributes) ? v.attributes : [];
        let color = "";
        let size = "";
        for (const a of attrs) {
          const name = String(a.productAttribute?.attributeName || "")
            .trim()
            .toLowerCase();
          const val = String(a.attributeValue || "").trim();
          if (!val) continue;
          if (name === "colour" || name === "color") color = val;
          else if (name === "size") size = val;
        }

        const skuKey = color ? `${masterSku}-${color}` : masterSku;
        if (!optionsMap.has(skuKey)) {
          optionsMap.set(skuKey, {
            sku: skuKey,
            masterSku,
            color,
            category,
            imageUrl: v.imageUrl || v.imgfileurl || fallbackImg,
            sizes: [],
          });
        }
        const entry = optionsMap.get(skuKey);
        if (!entry.imageUrl && (v.imageUrl || v.imgfileurl)) {
          entry.imageUrl = v.imageUrl || v.imgfileurl;
        }
        if (size && !entry.sizes.includes(size)) {
          entry.sizes.push(size);
        }
      }

      // Fill sizes from product.sizeList if variants had no Size attribute
      for (const entry of optionsMap.values()) {
        if (entry.masterSku === masterSku && entry.sizes.length === 0 && fallbackSizes.length > 0) {
          entry.sizes = [...fallbackSizes];
        }
      }
    } else if (Array.isArray(p.colors) && p.colors.length > 0) {
      for (const c of p.colors) {
        const color = String(c || "").trim();
        const skuKey = color ? `${masterSku}-${color}` : masterSku;
        if (!optionsMap.has(skuKey)) {
          optionsMap.set(skuKey, {
            sku: skuKey,
            masterSku,
            color,
            category,
            imageUrl: fallbackImg,
            sizes: [...fallbackSizes],
          });
        }
      }
    } else {
      if (!optionsMap.has(masterSku)) {
        optionsMap.set(masterSku, {
          sku: masterSku,
          masterSku,
          color: "",
          category,
          imageUrl: fallbackImg,
          sizes: [...fallbackSizes],
        });
      }
    }
  }

  return Array.from(optionsMap.values()).sort((a, b) =>
    a.sku.localeCompare(b.sku)
  );
}

export const getProductionTargetsRepo = async (userId) => {
  await ensureProductionTargetTable();

  const [targets, nextLotNo, products, parties, user] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "ProductionTarget" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    getNextLotNoForUser(userId),
    prisma.product.findMany({
      where: { userId, isActive: true },
      select: {
        id: true,
        masterSku: true,
        sku: true,
        category: true,
        sizeList: true,
        colors: true,
        imageUrl: true,
        imgfileurl: true,
        variants: {
          where: { isActive: true },
          select: {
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
      orderBy: { masterSku: "asc" },
    }),
    prisma.party.findMany({
      where: { userId, isActive: true },
      select: { id: true, partyName: true },
      orderBy: { partyName: "asc" },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, username: true, email: true },
    }),
  ]);

  return {
    targets: Array.isArray(targets) ? targets : [],
    nextLotNo,
    skuOptions: buildSkuOptionsFromProducts(products),
    parties,
    preparedBy: user?.fullName || user?.username || user?.email || "OrderOS User",
  };
};

function sanitizeSizeDetails(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const size = String(item?.size || "").trim();
      const rawQty = parseInt(item?.qty, 10);
      const qty = Number.isFinite(rawQty) && rawQty >= 0 ? rawQty : 0;
      return { size, qty };
    })
    .filter((item) => item.size !== "");
}

function parseOptionalDate(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export const createProductionTargetRepo = async (userId, payload = {}) => {
  await ensureProductionTargetTable();

  const productSku = String(payload.productSku || "").trim();
  if (!productSku) {
    const err = new Error("Please select a SKU.");
    err.statusCode = 400;
    throw err;
  }

  const sizeDetails = sanitizeSizeDetails(payload.sizeDetails);
  const totalQty = sizeDetails.reduce((sum, item) => sum + item.qty, 0);
  if (totalQty <= 0) {
    const err = new Error("Total quantity must be greater than 0.");
    err.statusCode = 400;
    throw err;
  }

  const lotNo = String(payload.lotNo || "").trim() || (await getNextLotNoForUser(userId));
  const masterSku = String(payload.masterSku || "").trim();
  const color = String(payload.color || "").trim();
  const category = String(payload.category || "").trim();
  const imageUrl = payload.imageUrl ? String(payload.imageUrl).trim() : null;
  const isUrgent = Boolean(payload.isUrgent);
  const status = payload.status === "Completed" ? "Completed" : "In Progress";
  const startDate = parseOptionalDate(payload.startDate) || new Date();
  const expCompletionDate = parseOptionalDate(payload.expCompletionDate);
  const partyId = payload.partyId ? String(payload.partyId).trim() : null;
  const partyName = payload.partyName ? String(payload.partyName).trim() : null;
  const soRefNo = payload.soRefNo ? String(payload.soRefNo).trim() : null;
  const refPartySku = payload.refPartySku ? String(payload.refPartySku).trim() : null;
  const preparedBy = payload.preparedBy ? String(payload.preparedBy).trim() : null;

  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "ProductionTarget" (
      "id", "userId", "lotNo", "masterSku", "productSku", "color", "category",
      "imageUrl", "sizeDetails", "totalQty", "isUrgent", "status",
      "startDate", "expCompletionDate", "partyId", "partyName",
      "soRefNo", "refPartySku", "preparedBy", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9::jsonb, $10, $11, $12,
      $13, $14, $15, $16,
      $17, $18, $19, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )`,
    id,
    userId,
    lotNo,
    masterSku,
    productSku,
    color,
    category,
    imageUrl,
    JSON.stringify(sizeDetails),
    totalQty,
    isUrgent,
    status,
    startDate,
    expCompletionDate,
    partyId,
    partyName,
    soRefNo,
    refPartySku,
    preparedBy
  );

  const created = await prisma.$queryRawUnsafe(
    `SELECT * FROM "ProductionTarget" WHERE "id" = $1`,
    id
  );
  return created[0];
};

export const updateProductionTargetRepo = async (userId, id, payload = {}) => {
  await ensureProductionTargetTable();

  const existing = await prisma.$queryRawUnsafe(
    `SELECT * FROM "ProductionTarget" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Production target not found.");
    err.statusCode = 404;
    throw err;
  }

  const cur = existing[0];
  const sizeDetails =
    payload.sizeDetails !== undefined
      ? sanitizeSizeDetails(payload.sizeDetails)
      : Array.isArray(cur.sizeDetails)
      ? cur.sizeDetails
      : [];
  const totalQty =
    payload.sizeDetails !== undefined
      ? sizeDetails.reduce((sum, item) => sum + item.qty, 0)
      : Number(cur.totalQty || 0);

  const status =
    payload.status !== undefined
      ? payload.status === "Completed"
        ? "Completed"
        : "In Progress"
      : cur.status;

  const isUrgent =
    payload.isUrgent !== undefined ? Boolean(payload.isUrgent) : Boolean(cur.isUrgent);

  const expCompletionDate =
    payload.expCompletionDate !== undefined
      ? parseOptionalDate(payload.expCompletionDate)
      : cur.expCompletionDate;

  const partyId = payload.partyId !== undefined ? payload.partyId || null : cur.partyId;
  const partyName =
    payload.partyName !== undefined ? payload.partyName || null : cur.partyName;
  const soRefNo = payload.soRefNo !== undefined ? payload.soRefNo || null : cur.soRefNo;
  const refPartySku =
    payload.refPartySku !== undefined ? payload.refPartySku || null : cur.refPartySku;

  await prisma.$executeRawUnsafe(
    `UPDATE "ProductionTarget" SET
      "sizeDetails" = $1::jsonb,
      "totalQty" = $2,
      "status" = $3,
      "isUrgent" = $4,
      "expCompletionDate" = $5,
      "partyId" = $6,
      "partyName" = $7,
      "soRefNo" = $8,
      "refPartySku" = $9,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $10 AND "userId" = $11`,
    JSON.stringify(sizeDetails),
    totalQty,
    status,
    isUrgent,
    expCompletionDate,
    partyId,
    partyName,
    soRefNo,
    refPartySku,
    id,
    userId
  );

  const updated = await prisma.$queryRawUnsafe(
    `SELECT * FROM "ProductionTarget" WHERE "id" = $1`,
    id
  );
  return updated[0];
};

export const deleteProductionTargetRepo = async (userId, id) => {
  await ensureProductionTargetTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "ProductionTarget" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Production target not found.");
    err.statusCode = 404;
    throw err;
  }
  await prisma.$executeRawUnsafe(
    `DELETE FROM "ProductionTarget" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id };
};
