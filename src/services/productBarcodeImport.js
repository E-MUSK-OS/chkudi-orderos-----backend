export function barcodeUpdates(rows, start, skuColumn, barcodeColumn, records, ambiguous, key = "Variant SKU") {
  const updates = new Map();
  if (barcodeColumn < 0) return updates;
  for (let i = start; i < rows.length; i++) {
    const raw = String(rows[i]?.[barcodeColumn] ?? "").trim().toLowerCase();
    if (!raw) continue;
    if (raw !== "yes" && raw !== "no") {
      throw new Error(`Row ${i + 1}: Generate Barcode must be Yes or No.`);
    }
    const sku = String(rows[i]?.[skuColumn] ?? "").trim().toLowerCase();
    const record = records.get(sku);
    if (!record || ambiguous.has(sku)) {
      throw new Error(`Row ${i + 1}: Generate Barcode requires a unique existing ${key}.`);
    }
    const value = raw === "yes" ? "Yes" : "No";
    if (updates.has(record.id) && updates.get(record.id) !== value) {
      throw new Error(`Row ${i + 1}: conflicting Generate Barcode values for ${sku}.`);
    }
    updates.set(record.id, value);
  }
  return updates;
}

export async function applyBarcodeUpdates(db, userId, updates, scope = "variant") {
  if (!updates.size) return;
  await db.$transaction(async tx => {
    const parents = new Set();
    for (const generateBarcode of ["Yes", "No"]) {
      const ids = [...updates].filter(([, value]) => value === generateBarcode).map(([id]) => id);
      if (!ids.length) continue;
      const wholeProduct = scope === "product";
      const where = { product: { userId }, [wholeProduct ? "productId" : "id"]: { in: ids } };
      const data = { generateBarcode };
      const variants = await tx.productVariant.findMany({
        where, select: { productId: true, asin: true, myntraSku: true },
      });
      const products = wholeProduct ? await tx.product.findMany({
        where: { userId, id: { in: ids } }, select: { asin: true, myntraSku: true },
      }) : [];
      if ((wholeProduct ? products : variants).length !== ids.length) throw new Error("Products changed during import. Download again.");
      if (wholeProduct) await tx.product.updateMany({ where: { userId, id: { in: ids } }, data });
      await tx.productVariant.updateMany({ where, data });
      const mappings = [...products, ...variants];
      const asins = mappings.map(v => v.asin).filter(Boolean);
      const myntraSkus = mappings.map(v => v.myntraSku).filter(Boolean);
      if (asins.length) await tx.asinImport.updateMany({
        where: { userId, asin: { in: asins, mode: "insensitive" } }, data,
      });
      if (myntraSkus.length) await tx.myntraImport.updateMany({
        where: { userId, myntraSku: { in: myntraSkus, mode: "insensitive" } }, data,
      });
      for (const variant of variants) parents.add(variant.productId);
    }
    if (scope === "product") return;
    // Compare siblings only after both groups have been updated.
    for (const generateBarcode of new Set(updates.values())) {
      await tx.product.updateMany({
        where: {
          userId, id: { in: [...parents] },
          variants: { every: { generateBarcode } },
        },
        data: { generateBarcode },
      });
    }
  });
}
