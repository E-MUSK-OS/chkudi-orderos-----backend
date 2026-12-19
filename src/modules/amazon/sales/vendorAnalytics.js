import { MARKETPLACE_IDS } from "../common/constants.js";

const market = MARKETPLACE_IDS.IN.id;
const reports = {
  forecast: ["GET_VENDOR_FORECASTING_REPORT", "forecastByAsin"],
  traffic: ["GET_VENDOR_TRAFFIC_REPORT", "trafficByAsin"],
  ppm: ["GET_VENDOR_NET_PURE_PRODUCT_MARGIN_REPORT", "netPureProductMarginByAsin"],
  hourlySales: ["GET_VENDOR_REAL_TIME_SALES_REPORT", "reportData"],
  hourlyInventory: ["GET_VENDOR_REAL_TIME_INVENTORY_REPORT", "reportData"],
  hourlyTraffic: ["GET_VENDOR_REAL_TIME_TRAFFIC_REPORT", "reportData"],
};

// VendorSales uses a composite account/day key. Keep non-sales snapshots outside the ISO date namespace.
export function analyticsKey(kind, day) {
  if (typeof kind !== "string" || !Object.hasOwn(reports, kind)) return null;
  return "analytics:" + kind + (["traffic", "ppm"].includes(kind) ? ":" + day : "");
}

export function analyticsRequest(kind, day, now = Date.now()) {
  const body = { reportType: reports[kind][0], marketplaceIds: [market] };
  if (kind === "forecast") return { ...body, reportOptions: { sellingProgram: "RETAIL" } };
  if (kind === "traffic" || kind === "ppm") {
    return { ...body, reportOptions: { reportPeriod: "DAY" },
      dataStartTime: day + "T00:00:00Z", dataEndTime: day + "T23:59:59Z" };
  }
  const hour = 3600000;
  const delayMinutes = kind === "hourlyTraffic" ? 115 : 5;
  const end = Math.floor((now - delayMinutes * 60000) / hour) * hour;
  return { ...body, dataStartTime: new Date(end - 24 * hour).toISOString(), dataEndTime: new Date(end).toISOString() };
}

const number = value => Number.isFinite(value) ? value : null;
const percent = value => Number.isFinite(value) ? Math.round(value * 10000) / 100 : null;

export function analyticsRows(json, kind, day) {
  const [type, field] = reports[kind];
  const spec = json?.reportSpecification;
  if (spec?.reportType !== type || !Array.isArray(spec.marketplaceIds) ||
      spec.marketplaceIds.length !== 1 || spec.marketplaceIds[0] !== market || !Array.isArray(json[field])) {
    throw Error("Unexpected Vendor analytics report");
  }
  const seen = new Set();
  return json[field].map(item => {
    const { asin, startDate, endDate, startTime, endTime } = item;
    const hourly = field === "reportData";
    const start = hourly ? startTime : startDate;
    const end = hourly ? endTime : endDate;
    const id = JSON.stringify([asin, start]);
    if (typeof asin !== "string" || !asin || seen.has(id) ||
        !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) ||
        (!hourly && kind !== "forecast" && (start !== day || end !== day))) {
      throw Error("Unexpected analytics row");
    }
    seen.add(id);
    if (kind === "forecast") return {
      asin, startDate, endDate, generated: item.forecastGenerationDate,
      mean: number(item.meanForecastUnits), p70: number(item.p70ForecastUnits),
      p80: number(item.p80ForecastUnits), p90: number(item.p90ForecastUnits),
    };
    if (kind === "ppm") return { asin, ppm: percent(item.netPureProductMargin) };
    if (kind === "traffic") return { asin, glanceViews: number(item.glanceViews) };
    const period = { asin, startTime, endTime };
    if (kind === "hourlyInventory") return { ...period, available: number(item.highlyAvailableInventory) };
    if (kind === "hourlyTraffic") return { ...period, glanceViews: number(item.glanceViews) };
    return { ...period, orderedUnits: number(item.orderedUnits), revenue: number(item.orderedRevenue),
      currency: spec.reportOptions?.currencyCode ?? null };
  });
}

export function withConversion(rows, sales) {
  const units = new Map(sales.map(row => [row.asin, number(row.orderedUnits)]));
  return rows.map(row => {
    const orderedUnits = units.get(row.asin) ?? null;
    return { ...row, orderedUnits,
      conversion: orderedUnits !== null && row.glanceViews > 0 ? percent(orderedUnits / row.glanceViews) : null };
  });
}
