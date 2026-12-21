import prisma from "../../../config/prisma.js";
import { loadCategoryHsnLookup, resolveCategoryHsn } from "./categoryHsn.js";

const key = value => value?.trim().toUpperCase();
const insensitive = values => ({ in: values, mode: "insensitive" });
const unique = values => [...new Map(values.filter(Boolean).map(v => [key(v), v])).values()];
const dimensions = p => ({ Gender: p.gender, Colour: p.colors?.[0], Size: p.sizeList });
const attrKey = name => key(name) === "COLOR" ? "COLOUR" : key(name);

export function planFamilies(products, matches) {
  const masters = new Map(matches.map(p => [key(p.masterSku), p]));
  const skus = new Set(), asins = new Set(), groups = new Map();
  for (const p of matches) {
    for (const row of [p, ...p.variants]) {
      for (const sku of [row.masterSku, row.sku, row.variantSku]) if (sku) skus.add(key(sku));
      if (row.asin) asins.add(key(row.asin));
    }
  }
  let existing = 0, conflicts = 0;
  for (const p of products) {
    const id = key(p.masterSku);
    const master = masters.get(id);
    const group = groups.get(id) ?? { master, children: [] };
    if (p.isParent && (group.parent || (master && (master.asin || !p.asin)))) {
      existing++;
      continue;
    }
    if ((!p.isParent && skus.has(key(p.sku))) || (p.asin && asins.has(key(p.asin)))) {
      existing++;
      continue;
    }
    if ((!master && skus.has(id) && !group.parent) ||
        (master && (!master.marketplace?.split(/,\s*/).includes("Amazon") ||
        (p.brand && master.brand && key(master.brand) !== key(p.brand))))) {
      conflicts++;
      continue;
    }
    if (p.isParent) group.parent = p;
    else group.children.push(p);
    groups.set(id, group);
    skus.add(key(p.sku));
    if (p.asin) asins.add(key(p.asin));
  }
  return { groups: [...groups.values()], existing, conflicts };
}

function familyFields({ master, children, parent }, hsnLookup) {
  const sample = children.find(p => p.isActive) ?? children[0];
  const colors = unique([...(master?.colors ?? []), ...children.flatMap(c => c.colors)]);
  const sizeList = unique([...(master?.sizeList?.split(",").map(v => v.trim()) ?? []),
    ...children.map(c => c.sizeList)]).join(", ");
  const fields = { colors, sizeList, gender: master?.gender || sample?.gender || parent?.gender || "" };
  const models = unique(children.filter(p => p.productName !== p.masterSku).map(p => p.productName));
  const parentModel = parent && parent.productName !== parent.masterSku ? parent.productName : null;
  const model = parentModel || (models.length === 1 ? models[0] : null);
  const category = master?.category || parent?.category || sample?.category;
  const resolvedHsn = resolveCategoryHsn(category, hsnLookup);
  if (master) {
    if (parent && !master.asin) fields.asin = parent.asin;
    if (!master.hsnCode && (resolvedHsn || sample?.hsnCode || parent?.hsnCode)) {
      fields.hsnCode = resolvedHsn || sample?.hsnCode || parent?.hsnCode;
    }
    // Amazon often returns the parent first, with model_name only on its children.
    if (model && master.productName === master.masterSku && !master.variants.length) fields.productName = model;
    if (!master.mrp && sample?.mrp && !master.variants.length) Object.assign(fields, { mrp: sample.mrp, isActive: sample.isActive });
    return fields;
  }
  const source = parent ?? sample;
  const { attributes, isParent, ...data } = source;
  const standalone = !parent && key(sample.masterSku) === key(sample.sku);
  return { ...data, ...fields, marketplace: "Amazon", generateBarcode: "No",
    productName: model || source.masterSku,
    sku: source.masterSku, asin: parent?.asin ?? (standalone ? sample.asin : null),
    hsnCode: resolvedHsn || source.hsnCode || sample?.hsnCode || null,
    mrp: source.mrp || sample?.mrp || null, isActive: Boolean(sample?.isActive),
    imageUrl: source.imageUrl || sample?.imageUrl };
}

// Parent listings describe a master only. Stock and ASIN mappings belong to real SKUs.
export async function saveVendorPage(userId, products, db = prisma) {
  if (!products.length) return { added: 0, existing: 0, inactive: 0, masters: 0, variants: 0, conflicts: 0 };
  return db.$transaction(async tx => {
    const skus = insensitive(products.flatMap(p => [p.masterSku, p.sku]));
    const asins = insensitive(products.map(p => p.asin).filter(Boolean));
    const matches = await tx.product.findMany({
      where: { userId, OR: [
        { masterSku: skus }, { sku: skus }, { asin: asins },
        { variants: { some: { OR: [{ variantSku: skus }, { asin: asins }] } } },
      ] },
      include: { variants: { select: { variantSku: true, asin: true } }, attributes: true },
    });
    const { groups, existing, conflicts } = planFamilies(products, matches);
    const fresh = groups.filter(g => !g.master);
    const result = { added: products.length - existing - conflicts, existing, conflicts,
      inactive: 0, masters: fresh.length, variants: 0 };
    if (!groups.length) return result;
    const hsnLookup = await loadCategoryHsnLookup(
      tx,
      userId,
      groups.map(g => g.master?.category || g.parent?.category || g.children[0]?.category),
    );
    if (fresh.length) {
      const count = await tx.product.count({ where: { userId } });
      if (count + fresh.length > 100000) throw Error("Product limit reached");
      const created = await tx.product.createManyAndReturn({
        data: fresh.map(group => ({ ...familyFields(group, hsnLookup), userId })),
      });
      const bySku = new Map(created.map(p => [key(p.masterSku), p]));
      for (const group of fresh) group.created = bySku.get(key((group.parent ?? group.children[0]).masterSku));
    }
    const children = [], attributes = new Map(), missing = [];
    for (const group of groups) {
      const master = group.master ?? group.created;
      if (group.master) await tx.product.update({
        where: { id: master.id, userId }, data: familyFields(group, hsnLookup),
      });
      const names = new Map((master.attributes ?? []).map(a => [attrKey(a.attributeName), a.id]));
      attributes.set(master.id, names);
      for (const p of group.children) {
        children.push({ productId: master.id, p });
        if (!p.isActive) result.inactive++;
        for (const [name, value] of Object.entries(dimensions(p))) {
          if (!value || names.has(attrKey(name))) continue;
          missing.push({ productId: master.id, userId, attributeName: name });
          names.set(attrKey(name), null);
        }
      }
    }
    if (!children.length) return result;
    if (missing.length) {
      const inserted = await tx.productAttribute.createManyAndReturn({ data: missing });
      for (const a of inserted) attributes.get(a.productId).set(attrKey(a.attributeName), a.id);
    }
    const variants = await tx.productVariant.createManyAndReturn({
      data: children.map(({ productId, p }) => ({ userId, productId, variantSku: p.sku,
        asin: p.asin, mrp: p.mrp ? Number(p.mrp) : null, isActive: p.isActive, imageUrl: p.imageUrl })),
      select: { id: true, variantSku: true },
    });
    result.variants = variants.length;
    const bySku = new Map(variants.map(v => [v.variantSku, v.id]));
    const values = children.flatMap(({ productId, p }) => Object.entries(dimensions(p))
      .filter(([, value]) => value).map(([name, attributeValue]) => ({
        userId, productVariantId: bySku.get(p.sku), attributeValue,
        productAttributeId: attributes.get(productId).get(attrKey(name)),
      })));
    if (values.length) await tx.productVariantAttribute.createMany({ data: values });
    const mapped = await tx.asinImport.findMany({ where: { userId, asin: asins }, select: { asin: true } });
    const known = new Set(mapped.map(row => key(row.asin)));
    const links = children.filter(({ p }) => p.asin && !known.has(key(p.asin)));
    if (links.length) await tx.asinImport.createMany({
      data: links.map(({ p }) => ({ userId, asin: p.asin, sku: p.sku, generateBarcode: "No" })),
    });
    const warehouses = await tx.warehouse.findMany({ where: { userId }, select: { id: true } });
    if (!warehouses.length) warehouses.push(await tx.warehouse.create({
      data: { userId, warehouseName: "Main Warehouse", warehouseCode: "WH-MAIN", isDefault: true },
      select: { id: true },
    }));
    await tx.productInventory.createMany({
      data: variants.flatMap(v => warehouses.map(w => ({ userId, productVariantId: v.id, warehouseId: w.id }))),
    });
    return result;
  }, { isolationLevel: "Serializable", timeout: 30000 });
}
