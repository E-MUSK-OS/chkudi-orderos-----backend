import { createHash } from "node:crypto";
import { amazonRead } from "./vendorOrders.js";
import { applyStatus } from "./vendorStatus.js";

const path = "/vendor/orders/v1/purchaseOrders";
const day = 86400000;
const ist = 330 * 60000;
export const indiaDate = (ms) => new Date(ms + ist).toISOString().slice(0, 10);
const clean = (value) => String(value ?? "").trim();
export const key = (value) => clean(value).toUpperCase();

export function requirePo(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { poError: true });
}

function midnight(date) {
  const ms = Date.parse(date + "T00:00:00+05:30");
  requirePo(Number.isFinite(ms) && indiaDate(ms) === date, "Choose valid dates.");
  return ms;
}

export async function fetchOrders(token, { from, to, number, vendorCode, changed }, read = amazonRead) {
  if (number) {
    requirePo(typeof number === "string" && /^[a-zA-Z0-9_-]{1,50}$/.test(number), "Invalid PO number.");
    const result = await read(token, path + "/" + encodeURIComponent(number), {});
    requirePo(key(result?.payload?.purchaseOrderNumber) === key(number), "PO not found.");
    return [result.payload];
  }
  const start = midnight(from);
  const end = midnight(to) + day;
  requirePo(
    start < end && end - start <= 31 * day && to <= indiaDate(Date.now()),
    "Select up to 31 days ending today or earlier.",
  );
  const orders = new Map();
  for (let since = start; since < end; since += 7 * day) {
    const until = Math.min(end, since + 7 * day, Date.now());
    const params = {
      includeDetails: true,
      limit: 100,
      [changed ? "changedAfter" : "createdAfter"]: new Date(since).toISOString(),
      [changed ? "changedBefore" : "createdBefore"]: new Date(until).toISOString(),
    };
    if (vendorCode) params.orderingVendorCode = vendorCode;
    const tokens = new Set();
    do {
      const result = await read(token, path, { ...params });
      const page = result?.payload;
      requirePo(
        page && !result.errors?.length && Array.isArray(page.orders ?? []),
        "Amazon returned an incomplete response.",
      );
      for (const po of page.orders ?? []) orders.set(key(po.purchaseOrderNumber), po);
      requirePo(orders.size <= 1000, "Too many POs. Choose a shorter period.");
      const next = page.pagination?.nextToken;
      requirePo(
        !next || (!tokens.has(next) && tokens.size < 100),
        "Amazon pagination failed. Narrow the date range.",
      );
      tokens.add(next);
      params.nextToken = next;
    } while (params.nextToken);
  }
  return [...orders.values()];
}

// Ambiguous identifiers must never silently pick a different product.
export function catalogIndex(products, mappings) {
  const index = new Map();
  function add(id, product) {
    const k = key(id);
    if (!k) return;
    index.set(k, index.has(k) && index.get(k) !== product ? null : product);
  }
  for (const p of products) {
    for (const id of [p.masterSku, p.sku, p.asin]) add(id, p);
    for (const variant of p.variants ?? []) {
      const item = { ...p, sku: variant.variantSku };
      add(variant.variantSku, item);
      add(variant.asin, item);
    }
  }
  for (const row of mappings) {
    const ids = [row.shortSku, row.barcodeSku, row.fullSku, row.asinBarcode, row.ordercookSku];
    const matches = new Set(ids.map((id) => index.get(key(id))).filter(Boolean));
    if (matches.size > 1) continue;
    const item = [...matches][0] ?? { sku: row.shortSku, productName: row.title };
    for (const id of ids) add(id, item);
  }
  return index;
}

export function normalizePo(order, catalog, amazonTitles = new Map()) {
  const d = order.orderDetails;
  const poNumber = key(order.purchaseOrderNumber);
  const vendorCode = key(d?.sellingParty?.partyId);
  const date = Date.parse(d?.purchaseOrderDate);
  requirePo(
    poNumber && vendorCode && Number.isFinite(date) && Array.isArray(d?.items) && d.items.length,
    "Missing PO details, vendor code or items.",
  );
  const items = d.items.map((line, i) => {
    const asin = clean(line.amazonProductIdentifier);
    const vendorSku = clean(line.vendorProductIdentifier);
    const q = line.orderedQuantity;
    const packs = q?.amount;
    const unit = key(q?.unitOfMeasure);
    const size = unit === "CASES" ? q.unitSize : 1;
    const quantity = packs * size;
    const price = line.netCost;
    requirePo(
      (asin || vendorSku) &&
        ["CASES", "EACHES"].includes(unit) &&
        Number.isSafeInteger(packs) &&
        packs >= 0 &&
        Number.isSafeInteger(size) &&
        size > 0 &&
        Number.isSafeInteger(quantity),
      "Review cancelled items, identifiers or pack quantities.",
    );
    requirePo(
      price?.currencyCode === "INR" &&
        !price.unitOfMeasure &&
        clean(price.amount) &&
        Number.isFinite(Number(price.amount)) &&
        Number(price.amount) >= 0,
      "Check INR unit cost or weight pricing.",
    );
    const bySku = catalog.get(key(vendorSku));
    const byAsin = catalog.get(key(asin));
    const p = bySku && byAsin && bySku !== byAsin ? null : (bySku ?? byAsin);
    const sku = p?.sku || p?.masterSku || vendorSku || asin;
    const unitPrice = Number(price.amount);
    const totalAmount = Math.round(unitPrice * quantity * 100) / 100;
    const lineNo = Number(line.itemSequenceNumber) || i + 1;
    const amazonProductName = asin ? amazonTitles?.get(key(asin)) || "" : "";
    const rawData = {
      Line: lineNo,
      SKU: sku,
      "Vendor SKU": vendorSku,
      ASIN: asin,
      Product: p?.productName || "",
      ...(amazonProductName ? { "Amazon product name": amazonProductName } : {}),
      Mapping: p ? "Mapped" : "Unmapped SKU",
      "Order units": packs,
      "Unit type": q.unitOfMeasure,
      "Pack size": size,
      "Requested quantity": quantity,
      "Unit cost": unitPrice,
      Amount: totalAmount,
      HSN: p?.hsnCode || "",
      "GST %": p?.gstRate ?? "",
      "Vendor code": vendorCode,
      "Ship to": clean(d.shipToParty?.partyId),
      "Ship window": clean(d.shipWindow),
      "Delivery window": clean(d.deliveryWindow),
    };
    return {
      id: poNumber + "-" + i,
      lineNo,
      sequence: clean(line.itemSequenceNumber),
      sku,
      asin,
      quantity,
      initialQuantity: quantity,
      scannedQuantity: 0,
      unitPrice,
      totalAmount,
      hsn: p?.hsnCode,
      taxRate: p?.gstRate,
      productTitle: p?.productName,
      rawData,
    };
  });
  const totalQuantity = items.reduce((n, item) => n + item.quantity, 0);
  requirePo(totalQuantity <= 2147483647, "PO quantity exceeds the supported range.");
  const totalAmount = items.reduce((n, item) => n + Math.round(item.totalAmount * 100), 0) / 100;
  const data = {
    poNumber,
    vendorCode,
    poDate: indiaDate(date),
    amazonState: applyStatus(order, items),
    items,
    totalQuantity,
    totalAmount,
    itemsCount: items.length,
    columns: Object.keys(items[0].rawData),
  };
  return {
    ...data,
    amazonRevision: createHash("sha256")
      .update(
        JSON.stringify([
          data,
          d.purchaseOrderChangedDate,
          d.items.map((i) => [i.listPrice, i.discountMultiplier]),
        ]),
      )
      .digest("hex"),
  };
}

export function importState(previous, data, storeId, accountId) {
  if (!previous) return "New";
  if (previous.storeId !== storeId) return "Other store";
  if (previous.vendorAccountId !== accountId) return "Duplicate";
  if (previous.vendorCode !== data.vendorCode) return "Vendor mismatch";
  if (previous.amazonRevision === data.amazonRevision) return "Imported";
  if (
    previous.status !== "Uploaded" ||
    !Array.isArray(previous.items) ||
    previous.items.some((i) => Number(i.scannedQuantity ?? 0) !== 0 || i.quantity !== i.initialQuantity)
  )
    return "Locked";
  return "Changed";
}
