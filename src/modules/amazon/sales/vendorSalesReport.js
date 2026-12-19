import axios from "axios";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { MARKETPLACE_IDS, SP_API_REGIONS } from "../common/constants.js";
import { amazonRead } from "../orders/vendorOrders.js";

const root = "/reports/2021-06-30";
const reportType = "GET_VENDOR_SALES_REPORT";
const dfPath = "/vendor/directFulfillment/orders/2021-12-28/purchaseOrders";

const inr = obj => (obj?.currencyCode === "INR" && Number.isFinite(obj.amount)) ? obj.amount : null;
const num = val => Number.isFinite(val) ? val : null;

export async function requestSalesReport(token, day, distributorView = "MANUFACTURING") {
  return createVendorReport(token, {
    reportType,
    marketplaceIds: [MARKETPLACE_IDS.IN.id],
    reportOptions: { reportPeriod: "DAY", distributorView, sellingProgram: "RETAIL" },
    dataStartTime: day + "T00:00:00Z",
    dataEndTime: day + "T23:59:59Z",
  });
}

export async function createVendorReport(token, body) {
  const result = await axios.post(SP_API_REGIONS.EU.endpoint + root + "/reports", body, { headers: { "x-amz-access-token": token }, timeout: 15000, maxRedirects: 0 });
  if (!result.data?.reportId) throw Error("Missing report ID");
  return result.data.reportId;
}

export function normalizeSalesReport(report, day) {
  const spec = report?.reportSpecification;
  if (spec?.reportType !== reportType || !spec.marketplaceIds?.includes(MARKETPLACE_IDS.IN.id) ||
      !Array.isArray(report.salesByAsin)) {
    throw Error("Unexpected sales report");
  }
  const seen = new Set();
  const rows = [];
  for (const item of report.salesByAsin) {
    const { asin, startDate, endDate } = item;
    if (!asin || typeof asin !== "string") throw Error("Invalid sales report row");
    if (startDate !== day || endDate !== day) continue;
    if (seen.has(asin)) throw Error("Invalid sales report row");
    seen.add(asin);
    rows.push({
      asin,
      orderedUnits: num(item.orderedUnits),
      orderedRevenue: inr(item.orderedRevenue),
      shippedUnits: num(item.shippedUnits),
      shippedRevenue: inr(item.shippedRevenue),
      shippedCogs: inr(item.shippedCogs),
      customerReturns: num(item.customerReturns),
    });
  }
  return rows;
}

export async function fetchSalesReport(token, reportId, day) {
  const json = await downloadVendorReport(token, reportId);
  if (json === null) return null;
  if (!json) return { rows: [], view: null };
  return {
    rows: normalizeSalesReport(json, day),
    view: json?.reportSpecification?.reportOptions?.distributorView || null,
  };
}

export async function downloadVendorReport(token, reportId) {
  const info = await amazonRead(token, root + "/reports/" + encodeURIComponent(reportId));
  if (["IN_QUEUE", "IN_PROGRESS"].includes(info.processingStatus)) return null;
  if (info.processingStatus === "DONE_NO_DATA") return undefined;
  if (info.processingStatus !== "DONE" || !info.reportDocumentId) throw Error("Report unavailable");
  const doc = await amazonRead(token, root + "/documents/" + encodeURIComponent(info.reportDocumentId));
  const url = new URL(doc.url);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".amazonaws.com") ||
      (doc.compressionAlgorithm && doc.compressionAlgorithm !== "GZIP")) {
    throw Error("Invalid document");
  }
  const limit = 100 * 1024 * 1024;
  const { data } = await axios.get(doc.url, {
    responseType: "arraybuffer", timeout: 30000, maxRedirects: 0, maxContentLength: limit,
  });
  const buffer = doc.compressionAlgorithm ? await promisify(gunzip)(data, { maxOutputLength: limit }) : data;
  return JSON.parse(buffer.toString("utf8"));
}

export async function fetchDirectSales(token, days = 7, read = amazonRead, maxPages = 10) {
  const safeDays = Math.min(Math.max(Number(days) || 7, 1), 30);
  const end = Date.now();
  const params = {
    createdAfter: new Date(end - safeDays * 86400000).toISOString(),
    createdBefore: new Date(end).toISOString(),
    includeDetails: true,
    limit: 100,
  };
  const orders = [];
  const byItem = new Map();
  let nextToken;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const data = await read(token, dfPath, { ...params, nextToken });
    if (!Array.isArray(data?.orders)) throw Error("Invalid Direct Fulfillment response");
    for (const order of data.orders) {
      const poNumber = order.purchaseOrderNumber;
      if (typeof poNumber !== "string") continue;
      const details = order.orderDetails ?? {};
      const items = Array.isArray(details.items) ? details.items : [];
      let orderUnits = 0;
      let orderAmount = 0;
      for (const item of items) {
        const qty = Number(item.orderedQuantity?.amount) || 0;
        const price = Number(item.netPrice?.amount) || 0;
        const lineTotal = qty * price;
        orderUnits += qty;
        orderAmount += lineTotal;
        const asin = item.buyerProductIdentifier || "";
        const vendorSku = item.vendorProductIdentifier || "";
        const itemKey = asin || vendorSku || "UNKNOWN";
        const prev = byItem.get(itemKey) || { asin, vendorSku, units: 0, revenue: 0, orders: new Set() };
        prev.units += qty;
        prev.revenue += lineTotal;
        prev.orders.add(poNumber);
        if (!prev.asin && asin) prev.asin = asin;
        if (!prev.vendorSku && vendorSku) prev.vendorSku = vendorSku;
        byItem.set(itemKey, prev);
      }
      orders.push({
        poNumber,
        orderDate: details.orderDate || null,
        orderStatus: details.orderStatus || "UNKNOWN",
        itemsCount: items.length,
        totalUnits: orderUnits,
        totalAmount: Math.round(orderAmount * 100) / 100,
      });
    }
    nextToken = data.pagination?.nextToken;
    if (!nextToken) break;
    if (page === maxPages - 1 && nextToken) truncated = true;
  }

  const items = [...byItem.values()].map(v => ({
    asin: v.asin,
    vendorSku: v.vendorSku,
    units: v.units,
    revenue: Math.round(v.revenue * 100) / 100,
    ordersCount: v.orders.size,
  }));

  const summary = {
    totalOrders: orders.length,
    totalUnits: orders.reduce((s, o) => s + o.totalUnits, 0),
    totalRevenue: Math.round(orders.reduce((s, o) => s + o.totalAmount, 0) * 100) / 100,
  };

  return { orders, items, summary, truncated, days: safeDays };
}
