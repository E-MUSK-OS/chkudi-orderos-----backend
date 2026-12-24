import * as xlsx from "xlsx";

const text = value => String(value ?? "").trim();
const key = value => text(value).toLowerCase();
const channelFields = ["ASIN", "Myntra SKU", "FSN Code"];

// Resolve flat Create sheets before the importer prefetches variant SKUs.
export function prepareCreateRows(rows, header, { master, variant, channels }, existing = []) {
  const headings = rows[header];
  if (master < 0) master = headings.push("Master SKU") - 1;
  if (variant < 0) variant = headings.push("Variant SKU") - 1;
  const counts = channels.map(() => new Map());
  const entries = rows.slice(header + 1).map((row, offset) => {
    const codes = channels.map((column, i) => {
      const code = text(row[column]);
      if (code) counts[i].set(key(code), (counts[i].get(key(code)) || 0) + 1);
      return code;
    });
    return { row, codes, number: header + offset + 2 };
  });
  const pair = (parent, child) => JSON.stringify([key(parent), key(child)]);
  const saved = new Map(existing.map(v => [
    pair(v.product.masterSku, v.variantSku), [v.asin, v.myntraSku, v.fsnCode],
  ]));
  const used = new Set();
  for (const { row, codes, number } of entries) {
    const unique = codes.find((code, i) => code && counts[i].get(key(code)) === 1);
    const identifier = unique || codes.find(Boolean);
    const sku = text(row[variant]);
    const parent = text(row[master]) || sku || identifier;
    if (!parent) throw new Error(`Row ${number}: provide Master SKU, ASIN, Myntra SKU or FSN.`);
    row[master] = parent;
    let child = sku || identifier || "";
    const conflicts = value => {
      const savedCodes = saved.get(pair(parent, value));
      return savedCodes && codes.some((code, i) => code && savedCodes[i] && key(savedCodes[i]) !== key(code));
    };
    const unavailable = value => used.has(pair(parent, value)) || conflicts(value);
    if (unavailable(child)) {
      const other = codes.find((code, i) => code && counts[i].get(key(code)) === 1 && !unavailable(code));
      if (!other) throw new Error(`Row ${number}: duplicate SKU for ${parent}. Provide a distinct identifier.`);
      child = other;
    }
    used.add(pair(parent, child));
    row[variant] = child;
  }
  return { master, variant };
}

// The profile export has one parent row per master and one child row per variant.
// Keep parent metadata separate: the first child's ASIN is not the parent's ASIN.
export function readProductProfile(workbook) {
  const { Products, Variants } = workbook.Sheets;
  if (!Products || !Variants) return null;
  const read = sheet => xlsx.utils.sheet_to_json(sheet, { defval: "", blankrows: false });
  const products = read(Products);
  if (!products.length || !("Master SKU" in products[0]) || !("Product Name" in products[0])) return null;
  const children = read(Variants);
  const parents = new Map();
  for (const p of products) {
    const master = text(p["Master SKU"]) || channelFields.map(field => text(p[field])).find(Boolean);
    if (!master || parents.has(key(master))) throw new Error(`Missing or repeated Master SKU in Products: ${master}`);
    parents.set(key(master), { ...p, "Master SKU": master });
  }
  const common = ["Master SKU", "Product Name", "SKU", "Brand", "Category", "Sub Category",
    "Marketplace", "Unit", "Dealer Rate", "Retail Rate", "HSN Code", "GST Rate (%)",
    "Opening Stock", "Minimum Stock", "Reorder Stock", "Reference Party", "Description"];
  const excluded = new Set([...common, "Available Stock", "Reserved Stock", "Variant SKU"]);
  const details = Object.keys(children[0] ?? {}).filter(name => !excluded.has(name));
  const rows = [[...common, "Variant SKU", ...details]];
  const populated = new Set();
  function append(p, child) {
    const sku = text(child?.["Variant SKU"]);
    if (child && !sku && !channelFields.some(field => text(child[field]))) {
      throw new Error(`Missing variant identifier for ${p["Master SKU"]}.`);
    }
    rows.push([...common.map(field => p[field] ?? ""), sku, ...details.map(field => child?.[field] ?? "")]);
  }
  for (const child of children) {
    const master = key(child["Master SKU"]);
    if (!parents.has(master)) throw new Error(`Unknown Master SKU in Variants: ${child["Master SKU"]}`);
    populated.add(master);
    append(parents.get(master), child);
  }
  for (const [master, p] of parents) if (!populated.has(master)) append(p, null);
  prepareCreateRows(rows, 0, {
    master: 0, variant: common.length, channels: channelFields.map(field => rows[0].indexOf(field)),
  });
  return { rows, parents };
}

export function parentFields(p) {
  return {
    asin: text(p.ASIN) || null, myntraSku: text(p["Myntra SKU"]) || null,
    fsnCode: text(p["FSN Code"]) || null, rackAddress: text(p["Rack Address"]) || null,
    gender: text(p.Gender) || null, marketplace: text(p.Marketplace) || "All",
    productCost: Number(p.Cost) || 0, mrp: text(p.MRP) || null,
    isActive: key(p.Status) !== "inactive",
  };
}
