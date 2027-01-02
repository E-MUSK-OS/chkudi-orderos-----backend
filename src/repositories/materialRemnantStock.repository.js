import prisma from "../config/prisma.js";

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function toNum(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

function norm(s) {
  return String(s || "").trim().toLowerCase();
}

export const getMaterialRemnantStockRepo = async (userId, filters = {}) => {
  const asOfDateRaw = String(filters.asOfDate || "").trim();
  const hasAsOf = Boolean(asOfDateRaw && !Number.isNaN(new Date(asOfDateRaw).getTime()));
  const asOfEnd = hasAsOf ? `${asOfDateRaw.slice(0, 10)}T23:59:59.999Z` : null;

  const inwardSql = hasAsOf
    ? `SELECT "id", "basketId", "materialId", "sku", "unit", "source", "refNo", "qty", "createdAt"
       FROM "RemnantInwardItem"
       WHERE "userId" = $1 AND "createdAt" <= $2::timestamp
       ORDER BY "createdAt" DESC`
    : `SELECT "id", "basketId", "materialId", "sku", "unit", "source", "refNo", "qty", "createdAt"
       FROM "RemnantInwardItem"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`;

  const outwardSql = hasAsOf
    ? `SELECT "id", "basketId", "inwardItemId", "sku", "qty"
       FROM "RemnantOutwardItem"
       WHERE "userId" = $1 AND "createdAt" <= $2::timestamp`
    : `SELECT "id", "basketId", "inwardItemId", "sku", "qty"
       FROM "RemnantOutwardItem"
       WHERE "userId" = $1`;

  const [baskets, inwards, outwards, materials, variants] = await Promise.all([
    safeQuery(
      `SELECT "id", "basketName", "basketGroup", "rackNo", "barcode", COALESCE("isFull", false) AS "isFull"
       FROM "RemnantBasket"
       WHERE "userId" = $1
       ORDER BY "basketName" ASC`,
      [userId]
    ),
    safeQuery(inwardSql, hasAsOf ? [userId, asOfEnd] : [userId]),
    safeQuery(outwardSql, hasAsOf ? [userId, asOfEnd] : [userId]),
    safeQuery(
      `SELECT "id", "materialName", "masterSku", "sku", "category", "imageUrl", "imgfileurl"
       FROM "Material"
       WHERE "userId" = $1`,
      [userId]
    ),
    safeQuery(
      `SELECT mv."variantSku", mv."imageUrl", mv."imgfileurl", m."masterSku", m."category"
       FROM "MaterialVariant" mv
       INNER JOIN "Material" m ON m."id" = mv."materialId"
       WHERE m."userId" = $1`,
      [userId]
    ),
  ]);

  // Index material metadata by normalized SKU
  const metaBySku = new Map();
  for (const m of materials) {
    const img = m.imageUrl || m.imgfileurl || "";
    const meta = {
      masterSku: String(m.masterSku || m.materialName || m.sku || "").trim(),
      category: String(m.category || "Fabric").trim() || "Fabric",
      imageUrl: img,
    };
    if (m.sku) metaBySku.set(norm(m.sku), meta);
    if (m.materialName) metaBySku.set(norm(m.materialName), meta);
  }
  for (const v of variants) {
    if (!v.variantSku) continue;
    metaBySku.set(norm(v.variantSku), {
      masterSku: String(v.masterSku || v.variantSku).trim(),
      category: String(v.category || "Fabric").trim() || "Fabric",
      imageUrl: v.imageUrl || v.imgfileurl || "",
    });
  }

  // Index outward qty by inwardItemId and fallback by (basketId::sku)
  const outByInwardId = new Map();
  const outByBasketSku = new Map();
  for (const o of outwards) {
    const q = toNum(o.qty);
    if (o.inwardItemId) {
      outByInwardId.set(o.inwardItemId, (outByInwardId.get(o.inwardItemId) || 0) + q);
    } else {
      const k = `${o.basketId}::${norm(o.sku)}`;
      outByBasketSku.set(k, (outByBasketSku.get(k) || 0) + q);
    }
  }

  const basketById = new Map();
  for (const b of baskets) {
    basketById.set(b.id, b);
  }

  const activeRemnantPieces = [];
  for (const inw of inwards) {
    let usedOut = outByInwardId.get(inw.id) || 0;
    const fbKey = `${inw.basketId}::${norm(inw.sku)}`;
    const fbOut = outByBasketSku.get(fbKey) || 0;
    const rawQty = toNum(inw.qty);
    let rem = Math.max(0, rawQty - usedOut);
    if (rem > 0 && fbOut > 0) {
      const take = Math.min(rem, fbOut);
      rem -= take;
      outByBasketSku.set(fbKey, fbOut - take);
    }
    if (rem <= 0) continue;

    const b = basketById.get(inw.basketId) || {};
    activeRemnantPieces.push({
      id: inw.id,
      basketId: inw.basketId,
      basketName: String(b.basketName || "-").trim(),
      basketGroup: String(b.basketGroup || "").trim(),
      rackNo: String(b.rackNo || "-").trim(),
      barcode: String(b.barcode || "").trim(),
      sku: String(inw.sku || "").trim(),
      unit: String(inw.unit || "Mtr").trim() || "Mtr",
      source: String(inw.source || "").trim(),
      refNo: String(inw.refNo || "").trim(),
      qty: Number(rem.toFixed(2)),
    });
  }

  // 1. Material Wise aggregation
  const matMap = new Map();
  for (const p of activeRemnantPieces) {
    const k = `${norm(p.sku)}::${norm(p.unit)}`;
    if (!matMap.has(k)) {
      const meta = metaBySku.get(norm(p.sku)) || {
        masterSku: p.sku.includes("-") ? p.sku.replace(/-[^-]+$/, "") : p.sku,
        category: "Fabric",
        imageUrl: "",
      };
      matMap.set(k, {
        sku: p.sku,
        masterSku: meta.masterSku,
        category: meta.category,
        unit: p.unit,
        imageUrl: meta.imageUrl,
        totalQty: 0,
        count: 0,
        items: [],
      });
    }
    const g = matMap.get(k);
    g.totalQty = Number((g.totalQty + p.qty).toFixed(2));
    g.count += 1;
    g.items.push(p);
  }

  const fMatSku = norm(filters.materialSku);
  const materialWise = Array.from(matMap.values())
    .filter((m) => !fMatSku || norm(m.sku).includes(fMatSku) || norm(m.masterSku).includes(fMatSku))
    .sort((a, b) => b.totalQty - a.totalQty);

  const materialTotals = {
    totalQty: Number(materialWise.reduce((s, m) => s + m.totalQty, 0).toFixed(2)),
    totalCount: materialWise.reduce((s, m) => s + m.count, 0),
  };

  // 2. Basket Wise aggregation
  const basketGroupMap = new Map();
  for (const b of baskets) {
    basketGroupMap.set(b.id, {
      id: b.id,
      basketName: b.basketName,
      basketGroup: b.basketGroup || "",
      rackNo: b.rackNo || "R-01",
      barcode: b.barcode || "",
      isFull: Boolean(b.isFull),
      totalQty: 0,
      unit: "Mtr",
      items: [],
    });
  }

  for (const p of activeRemnantPieces) {
    if (!basketGroupMap.has(p.basketId)) continue;
    const bg = basketGroupMap.get(p.basketId);
    bg.totalQty = Number((bg.totalQty + p.qty).toFixed(2));
    bg.unit = p.unit || bg.unit;
    bg.items.push({
      id: p.id,
      sku: p.sku,
      qty: p.qty,
      unit: p.unit,
    });
  }

  const fBasket = norm(filters.basketName);
  const basketWise = Array.from(basketGroupMap.values())
    .filter((b) => b.totalQty > 0 && b.items.length > 0)
    .filter((b) => !fBasket || norm(b.basketName).includes(fBasket) || norm(b.barcode).includes(fBasket))
    .sort((a, b) => b.totalQty - a.totalQty || a.basketName.localeCompare(b.basketName));

  return {
    materialWise,
    materialTotals,
    basketWise,
  };
};

export const toggleRemnantBasketFullRepo = async (userId, basketId, isFull) => {
  await prisma.$executeRawUnsafe(
    `UPDATE "RemnantBasket"
     SET "isFull" = $3, "updatedAt" = NOW()
     WHERE "id" = $1 AND "userId" = $2`,
    basketId,
    userId,
    Boolean(isFull)
  );
  return { id: basketId, isFull: Boolean(isFull) };
};
