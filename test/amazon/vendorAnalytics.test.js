import test from "node:test";
import assert from "node:assert/strict";
import { analyticsRequest, analyticsKey, analyticsRows, withConversion } from "../../src/modules/amazon/sales/vendorAnalytics.js";

const day = "2026-12-13";
const item = { asin: "B123456789", startDate: day, endDate: day };
const now = Date.parse("2026-12-18T10:06:00Z");
const spec = kind => analyticsRequest(kind, day, now);

test("latest Retail forecast accepts multiple weeks per ASIN without date parameters", () => {
  const reportSpecification = spec("forecast");
  assert.equal(reportSpecification.reportType, "GET_VENDOR_FORECASTING_REPORT");
  assert.equal(reportSpecification.dataStartTime, undefined);
  assert.equal(reportSpecification.reportOptions.sellingProgram, "RETAIL");
  const row = { ...item, meanForecastUnits: 1.1, p70ForecastUnits: 2, p80ForecastUnits: 3, p90ForecastUnits: 4 };
  const rows = analyticsRows({ reportSpecification, forecastByAsin: [row,
    { ...row, startDate: "2026-12-20", endDate: "2026-12-26" }] }, "forecast");
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].mean, rows[0].p70, rows[0].p80, rows[0].p90], [1.1, 2, 3, 4]);
});

test("daily traffic joins sales by ASIN and distinguishes missing from zero", () => {
  const reportSpecification = spec("traffic");
  assert.deepEqual(reportSpecification.reportOptions, { reportPeriod: "DAY" });
  const rows = analyticsRows({ reportSpecification, trafficByAsin: [{ ...item, glanceViews: 40 }] }, "traffic", day);
  const sales = [{ asin: item.asin, orderedUnits: 3 }];
  assert.equal(withConversion(rows, sales)[0].conversion, 7.5);
  assert.equal(withConversion(rows, [ { asin: "other", orderedUnits: 9 } ])[0].conversion, null);
  assert.equal(withConversion([{ ...item, glanceViews: 0 }], sales)[0].conversion, null);
  assert.equal(withConversion(rows, [{ asin: item.asin, orderedUnits: 0 }])[0].conversion, 0);
});

test("Net PPM scales fractions and rejects wrong store, date, type and duplicate ASIN", () => {
  const doc = { reportSpecification: spec("ppm"), netPureProductMarginByAsin: [{ ...item, netPureProductMargin: -0.1234 }] };
  assert.equal(analyticsRows(doc, "ppm", day)[0].ppm, -12.34);
  assert.throws(() => analyticsRows(doc, "ppm", "2026-12-12"));
  assert.throws(() => analyticsRows(doc, "traffic", day));
  assert.throws(() => analyticsRows({ ...doc, netPureProductMarginByAsin: [item, item] }, "ppm", day));
  doc.reportSpecification.marketplaceIds = ["other"];
  assert.throws(() => analyticsRows(doc, "ppm", day));
});

test("hourly windows allow publication delay and preserve cancellations, empty inventory and zeroes", () => {
  const read = (kind, fields) => {
    const reportSpecification = spec(kind);
    const { dataStartTime, dataEndTime } = reportSpecification;
    assert.equal(Date.parse(dataEndTime) - Date.parse(dataStartTime), 86400000);
    assert.equal(dataEndTime.slice(11, 13), kind === "hourlyTraffic" ? "08" : "10");
    const reportData = [{ asin: item.asin, startTime: dataStartTime, endTime: new Date(Date.parse(dataStartTime) + 3600000).toISOString(), ...fields }];
    return analyticsRows({ reportSpecification, reportData }, kind)[0];
  };
  assert.equal(read("hourlySales", { orderedUnits: -1 }).orderedUnits, -1);
  assert.equal(read("hourlyTraffic", { glanceViews: 2 }).glanceViews, 2);
  assert.equal(read("hourlyInventory", { highlyAvailableInventory: 0 }).available, 0);
  assert.deepEqual(analyticsRows({ reportSpecification: spec("hourlyInventory"), reportData: [] }, "hourlyInventory"), []);
  assert.equal(analyticsKey("constructor", day), null);
  assert.notEqual(analyticsKey("traffic", day), analyticsKey("ppm", day));
});
