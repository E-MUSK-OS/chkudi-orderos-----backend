import { MARKETPLACE_IDS } from "../common/constants.js";
import { createProductSchema } from "../../../validations/product.validation.js";
import { resolveCategoryHsn } from "./categoryHsn.js";

const india = MARKETPLACE_IDS.IN.id;
export const isVendorGroup = value => /^amzn1\.vg\./i.test(value);
const validCode = code => /^[A-Z0-9][A-Z0-9_.-]{0,63}$/i.test(code) && !isVendorGroup(code);

// Vendor OAuth identifies a group. Listings requires the selling party from a PO.
export async function discoverCodes(read, now = Date.now()) {
  const codes = new Set();
  const day = 86400000;
  for (let week = 0; week < 4 && !codes.size; week++) {
    const until = now - week * 7 * day;
    const seen = new Set();
    let nextToken;
    do {
      const data = await read("/vendor/orders/v1/purchaseOrders", {
        includeDetails: true, limit: 100, nextToken,
        createdAfter: new Date(until - 7 * day).toISOString(),
        createdBefore: new Date(until).toISOString(),
      });
      if (!data?.payload || data.errors?.length) throw Error("Invalid order response");
      for (const order of data.payload.orders ?? []) {
        const code = clean(order.orderDetails?.sellingParty?.partyId).toUpperCase();
        if (validCode(code)) codes.add(code);
      }
      nextToken = data.payload.pagination?.nextToken;
      if (nextToken && seen.has(nextToken)) throw Error("Repeated order page");
      seen.add(nextToken);
    } while (nextToken);
  }
  return [...codes].sort();
}
const clean = value => typeof value === "string" ? value.trim() : "";
const forIndia = values => Array.isArray(values)
  ? values.find(v => v?.marketplace_id === india) ?? values.find(v => v && !v.marketplace_id)
  : undefined;

// A missing MRP is allowed only for inactive imports awaiting review.
const importSchema = createProductSchema.extend({ mrp: createProductSchema.shape.mrp.nullable() });

// Older apparel listings often omit Amazon's variation relationship.
export function apparelFamily(sku, color, size) {
  const suffix = sku.match(/-(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-9]XL|[1-5]\d|FREE SIZE)$/i);
  if (!suffix || (!color && !size)) return null;
  const base = sku.slice(0, -suffix[0].length);
  const style = base.match(/^(.+?-\d{4})(?:-(.+))?$/);
  const master = style?.[1] ?? (color && base.toLowerCase().endsWith("-" + color.toLowerCase())
    ? base.slice(0, -color.length - 1) : base);
  if (master.length < 2 || !/[a-z]/i.test(master) || (!style && !size && base === master)) return null;
  return { master, size: size || suffix[1] };
}

function modelNameForMaster(model, masterSku, sku) {
  if (model.length < 2) return masterSku;
  // Some apparel models repeat the exact colour/size suffix of the child SKU.
  const suffix = sku.startsWith(masterSku + "-") ? sku.slice(masterSku.length) : "";
  if (suffix && model !== masterSku && model.toLowerCase().endsWith(suffix.toLowerCase())) {
    const base = model.slice(0, -suffix.length).trim();
    if (base.length >= 2) return base;
  }
  return model;
}

export function mapListing(item) {
  const summary = item?.summaries?.find(s => s.marketplaceId === india) ?? {};
  const attr = name => clean(forIndia(item?.attributes?.[name])?.value);
  const asin = clean(summary.asin).toUpperCase() || null;
  const sku = clean(item?.sku);
  if (!sku || sku.length > 100 || (asin && !/^[A-Z0-9]{10}$/.test(asin))) return null;
  const title = clean(summary.itemName) || attr("item_name");
  const category = clean(summary.productType).replaceAll("_", " ") || attr("item_type_name");
  const price = forIndia(item?.attributes?.list_price);
  const amount = Number(price?.value ?? price?.value_with_tax);
  const mrp = price?.currency === "INR" && Number.isFinite(amount) && amount > 0 ? String(amount) : null;
  const relationship = item.relationships?.find(r => r.marketplaceId === india)
    ?.relationships?.find(r => r.type === "VARIATION");
  const parent = clean(relationship?.parentSkus?.[0]) ||
    clean(forIndia(item.attributes?.child_parent_sku_relationship)?.parent_sku);
  const isParent = attr("parentage_level") === "parent" || Boolean(relationship?.childSkus?.length);
  const color = attr("color");
  const size = attr("size") || clean(forIndia(item.attributes?.apparel_size)?.size).toUpperCase();
  const inferred = !isParent && apparelFamily(sku, color, size);
  const masterSku = parent || inferred?.master || (sku.length > 1 ? sku : asin || "Amazon-" + sku);
  const gender = attr("target_gender");
  const childSize = size || inferred?.size || (parent && sku.startsWith(parent + "-")
    ? sku.match(/-(XS|S|M|L|X+L|[2-9]XL|\d{2})$/i)?.[1] : "");
  const parsedCategory = (category.length >= 2 ? category : "Uncategorized").slice(0, 100);
  const parsed = importSchema.safeParse({
    masterSku, sku, asin, mrp, marketplace: ["Amazon"],
    productName: modelNameForMaster(attr("model_name"), masterSku, sku).slice(0, 255),
    category: parsedCategory,
    hsnCode: resolveCategoryHsn(parsedCategory),
    brand: attr("brand").slice(0, 100),
    description: attr("product_description").slice(0, 1000),
    sizeList: (childSize || "").slice(0, 500),
    gender: ({ male: "Men", female: "Women", unisex: "Unisex" })[gender] || gender,
    colors: color ? [color] : [],
    isActive: Boolean(mrp && title.length >= 2 && category.length >= 2),
  });
  if (!parsed.success) return null;
  parsed.data.isParent = isParent;
  const image = clean(summary.mainImage?.link);
  if (/^https:\/\/(?:m\.media-amazon\.com|images(?:-na)?\.ssl-images-amazon\.com)\//i.test(image)) {
    parsed.data.imageUrl = image;
  }
  return parsed.data;
}

export async function importPage({ code, start, end, pageToken, selection }, read) {
  if (!validCode(code)) throw Error("Expected an ordering vendor code");
  if (selection && (!["lookup", "children", "find", "items"].includes(selection.mode) || !selection.skus?.length)) {
    throw Error("Expected a targeted SKU lookup");
  }
  const requested = selection && new Set(selection.skus.map(s => s.toUpperCase()));
  const direct = selection?.mode === "lookup" || selection?.mode === "items";
  const filter = direct
    ? { identifiersType: "SKU", identifiers: (selection.mode === "items" ? selection.identifiers : selection.skus).join(",") }
    : selection?.mode === "children" ? { variationParentSku: selection.skus[0] } : {};
  const data = await read("/listings/2021-08-01/items/" + encodeURIComponent(code), {
    marketplaceIds: india, includedData: "summaries,attributes,relationships", pageSize: 20,
    ...(direct ? {} : {
      createdAfter: new Date(start).toISOString(), createdBefore: new Date(end).toISOString(),
      sortBy: "createdDate", sortOrder: "ASC",
    }),
    ...filter, pageToken,
  });
  if (!Array.isArray(data?.items)) throw Error("Invalid listings response");
  // Split inclusive time windows before saving any rows to avoid the search result cap.
  if (!direct && !pageToken && data.numberOfResults >= 1000 && end > start) {
    const mid = Math.floor((start + end) / 2);
    return { split: mid };
  }
  const result = { products: [], failed: 0,
    next: data.pagination?.nextToken || null, limited: data.numberOfResults > 1000 && start === end };
  for (const item of data.items) {
    try {
      const product = mapListing(item);
      if (!product) {
        if (!requested || requested.has(clean(item?.sku).toUpperCase())) result.failed++;
        continue;
      }
      const master = product.masterSku.toUpperCase();
      if (requested && !requested.has(master)) {
        const number = selection.mode === "find" && master.match(/-(\d+)$/)?.[1];
        if (!number || !requested.has(number)) continue;
      }
      result.products.push(product);
    } catch {
      result.failed++;
    }
  }
  if (selection?.mode === "find") {
    // Read-only discovery. Only the requested matches travel back to this import.
    const { products, ...page } = result;
    return { ...page, checked: data.items.length, candidates: products.map(({ masterSku, sku, isParent }) =>
      ({ masterSku, sku, isParent })) };
  }
  if (selection) {
    result.matched = [...new Set(result.products.map(p => p.masterSku))];
    result.parents = result.products.filter(p => p.isParent).map(p => p.masterSku);
  }
  return result;
}

// Fetch the parent and its children together, without serial browser and database
// round trips for every 20 rows. Bound each request and resume larger families by cursor.
export async function fetchImportBatch(input, read) {
  const mode = input.selection?.mode;
  if (mode !== "lookup" && mode !== "children") return importPage(input, read);
  const started = Date.now();
  async function childPages(sku, pageToken) {
    const query = { ...input, selection: { mode: "children", skus: [sku] }, pageToken };
    const first = await importPage(query, read);
    if ("split" in first) return first;
    const seen = new Set([pageToken]);
    for (let count = 1; first.next && count < 3 && Date.now() - started < 4500; count++) {
      if (seen.has(first.next)) throw Error("Repeated Amazon listings cursor");
      seen.add(first.next);
      const page = await importPage({ ...query, pageToken: first.next }, read);
      first.products.push(...page.products);
      first.failed += page.failed;
      first.next = page.next;
      first.limited ||= page.limited;
    }
    if (first.next && seen.has(first.next)) throw Error("Repeated Amazon listings cursor");
    first.matched = [...new Set(first.products.map(p => p.masterSku))];
    return first;
  }
  if (mode === "children") return childPages(input.selection.skus[0], input.pageToken);
  // For short lists start both types of query immediately. A child query can also
  // find a family whose parent record is missing. Numeric styles use separate discovery.
  const skus = input.selection.skus;
  const eager = !input.pageToken && skus.length <= 2 ? skus.filter(s => !/^\d+$/.test(s)) : [];
  const [page, children] = await Promise.all([
    importPage(input, read),
    Promise.all(eager.map(s => childPages(s).catch(() => null))),
  ]);
  const parents = new Set(page.parents);
  const included = new Set(page.products.map(p => p.sku));
  page.continuations = [];
  for (const [i, child] of children.entries()) {
    const sku = eager[i];
    if (!child || "split" in child) {
      // Retry separately so a failed child query cannot hide or discard other parents.
      parents.add(sku);
      continue;
    }
    for (const parent of parents) if (parent.toUpperCase() === sku.toUpperCase()) parents.delete(parent);
    for (const product of child.products) {
      if (!included.has(product.sku)) page.products.push(product);
      included.add(product.sku);
    }
    page.failed += child.failed;
    page.limited ||= child.limited;
    if (child.next) page.continuations.push({ sku, token: child.next });
  }
  page.parents = [...parents];
  page.matched = [...new Set(page.products.map(p => p.masterSku))];
  return page;
}

// Amortize browser round trips and account checks over several Amazon pages.
// Discard non-matches immediately and return a cursor for the same date window.
export async function findLiveMatches(input, read) {
  if (input.selection?.mode !== "find") throw Error("Expected a live search");
  const result = { checked: 0, candidates: [], next: null, limited: false, failed: 0 };
  const seen = new Set();
  const started = Date.now();
  let pageToken = input.pageToken;
  for (let count = 0; count < 8; count++) {
    const page = await importPage({ ...input, pageToken }, read);
    if ("split" in page) return page;
    result.checked += page.checked;
    result.failed += page.failed;
    result.candidates.push(...page.candidates);
    result.next = page.next;
    result.limited = page.limited;
    if (pageToken) seen.add(pageToken);
    if (seen.has(page.next)) throw Error("Repeated Amazon listings cursor");
    if (!page.next || page.limited || Date.now() - started >= 6000) break;
    pageToken = page.next;
  }
  return result;
}
