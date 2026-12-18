import axios from "axios";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { MARKETPLACE_IDS, SP_API_REGIONS } from "../common/constants.js";
import { amazonRead } from "../orders/vendorOrders.js";

const root = "/reports/2021-06-30";
const reportType = "GET_VENDOR_INVENTORY_REPORT";
const dayMs = 86400000;

// Amazon Vendor Retail Analytics uses PST. Allow 72 hours after the day closes.
export function dateRange(now = Date.now()) {
  const date = days => new Date(now - 8 * 3600000 - days * dayMs).toISOString().slice(0, 10);
  return { min: date(1459), max: date(4) };
}

export function validDay(day, { min, max } = dateRange()) {
  return typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) && day >= min && day <= max &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
}

export async function requestReport(token, day) {
  const result = await axios.post(SP_API_REGIONS.EU.endpoint + root + "/reports", {
    reportType, marketplaceIds: [MARKETPLACE_IDS.IN.id],
    reportOptions: { reportPeriod: "DAY", distributorView: "SOURCING", sellingProgram: "RETAIL" },
    dataStartTime: day + "T00:00:00Z",
    dataEndTime: day + "T23:59:59Z",
  }, { headers: { "x-amz-access-token": token }, timeout: 15000, maxRedirects: 0 });
  if (!result.data?.reportId) throw Error("Missing report ID");
  return result.data.reportId;
}

export function normalizeReport(report, day) {
  const spec = report?.reportSpecification;
  if (spec?.reportType !== reportType || !spec.marketplaceIds?.includes(MARKETPLACE_IDS.IN.id) ||
      !Array.isArray(report.inventoryByAsin)) throw Error("Unexpected inventory report");
  const seen = new Set();
  const number = value => Number.isFinite(value) ? value : null;
  const rows = [];
  for (const item of report.inventoryByAsin) {
    const { asin, startDate, endDate, sellableOnHandInventoryCost: cost } = item;
    if (!asin || typeof asin !== "string") throw Error("Invalid report row");
    if (startDate !== day || endDate !== day) continue;
    if (seen.has(asin)) throw Error("Invalid report row");
    seen.add(asin);
    rows.push({
      asin, sellable: number(item.sellableOnHandInventoryUnits),
      unsellable: number(item.unsellableOnHandInventoryUnits),
      open: number(item.openPurchaseOrderUnits), received: number(item.netReceivedInventoryUnits),
      aged: number(item.aged90PlusDaysSellableInventoryUnits), unhealthy: number(item.unhealthyInventoryUnits),
      value: cost?.currencyCode === "INR" ? number(cost.amount) : null,
      sellThrough: number(item.sellThroughRate), confirmation: number(item.vendorConfirmationRate),
      lead: number(item.averageVendorLeadTimeDays), outRate: number(item.procurableProductOutOfStockRate),
    });
  }
  return rows;
}

export async function fetchReport(token, reportId, day) {
  const info = await amazonRead(token, root + "/reports/" + encodeURIComponent(reportId));
  if (["IN_QUEUE", "IN_PROGRESS"].includes(info.processingStatus)) return null;
  if (info.processingStatus !== "DONE" || !info.reportDocumentId) throw Error("Report unavailable");
  const doc = await amazonRead(token, root + "/documents/" + encodeURIComponent(info.reportDocumentId));
  const url = new URL(doc.url);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".amazonaws.com") ||
      (doc.compressionAlgorithm && doc.compressionAlgorithm !== "GZIP")) throw Error("Invalid document");
  const limit = 100 * 1024 * 1024;
  const { data } = await axios.get(doc.url, {
    responseType: "arraybuffer", timeout: 30000, maxRedirects: 0, maxContentLength: limit,
  });
  const buffer = doc.compressionAlgorithm ? await promisify(gunzip)(data, { maxOutputLength: limit }) : data;
  return normalizeReport(JSON.parse(buffer.toString("utf8")), day);
}
