import { AppError } from "./AppError.js";

function normalize(value) {
  const key = String(value ?? "").trim().toUpperCase();
  return key === "--" ? "" : key;
}

export function matchCurrentStockRows(products, rows, marketplace) {
  // Parent ASINs can repeat on a child. Only variant ASINs identify inventory.
  const byAsin = new Map();
  for (const product of products) {
    for (const variant of product.variants) {
      const asin = normalize(variant.asin);
      if (!asin) continue;
      if (!byAsin.has(asin)) byAsin.set(asin, new Set());
      byAsin.get(asin).add(variant.id);
    }
  }

  const updatesByVariantId = new Map();
  const unmatched = new Set();
  let skippedMultiAsinCount = 0;
  let missingAsinCount = 0;
  for (const [index, row] of rows.entries()) {
    const asin = normalize(marketplace ? row.MarketplaceASIN : row.ASIN);
    if (!asin) {
      missingAsinCount++;
      continue;
    }
    if (asin.split(/[,;|/\s]+/).filter(Boolean).length > 1) {
      skippedMultiAsinCount++;
      continue;
    }
    const ids = byAsin.get(asin);
    if (!ids) {
      unmatched.add(asin);
      continue;
    }
    if (ids.size !== 1) {
      throw new AppError(`Row ${index + 2}: ASIN ${asin} belongs to multiple variants. No stock was updated.`, 400);
    }
    const raw = marketplace ? row.MarketplaceReservedCurrentStock
      : String(row["Current Stock"] ?? "").trim() ? row["Current Stock"] : row.Stock;
    if (!String(raw ?? "").trim()) continue;
    const stock = Number(raw);
    if (!Number.isSafeInteger(stock) || stock < 0 || stock > 2147483647) {
      throw new AppError(`Invalid stock on row ${index + 2}. Enter a non-negative whole number.`, 400);
    }
    const [id] = ids;
    if (updatesByVariantId.has(id) && updatesByVariantId.get(id) !== stock) {
      throw new AppError(`Conflicting quantities for the same variant on row ${index + 2}. No stock was updated.`, 400);
    }
    updatesByVariantId.set(id, stock);
  }
  return { updatesByVariantId, unmatchedAsins: [...unmatched], skippedMultiAsinCount, missingAsinCount };
}
