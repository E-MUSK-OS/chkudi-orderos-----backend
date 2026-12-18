import test from "node:test";
import assert from "node:assert/strict";
import { MARKETPLACE_IDS } from "../../src/modules/amazon/common/constants.js";
import { dateRange, validDay, normalizeReport } from "../../src/modules/amazon/inventory/vendorReport.js";

test("Vendor inventory dateRange enforces PST 72-hour lag and 1459-day window", () => {
  const now = Date.UTC(2026, 11, 18, 12, 0, 0); // 2026-12-18 12:00 UTC = 04:00 PST
  const range = dateRange(now);
  assert.equal(range.max, "2026-12-14");
  assert.equal(validDay("2026-12-14", range), true);
  assert.equal(validDay("2026-12-15", range), false);
  assert.equal(validDay("2026-02-30", range), false);
  assert.equal(validDay("not-a-date", range), false);
});

test("normalizeReport parses GET_VENDOR_INVENTORY_REPORT rows and rejects invalid payloads", () => {
  const day = "2026-12-14";
  const rows = normalizeReport({
    reportSpecification: {
      reportType: "GET_VENDOR_INVENTORY_REPORT",
      marketplaceIds: [MARKETPLACE_IDS.IN.id],
    },
    inventoryByAsin: [
      {
        asin: "B0ABC12345",
        startDate: day,
        endDate: day,
        sellableOnHandInventoryUnits: 1250,
        unsellableOnHandInventoryUnits: 25,
        openPurchaseOrderUnits: 500,
        netReceivedInventoryUnits: 800,
        aged90PlusDaysSellableInventoryUnits: 150,
        unhealthyInventoryUnits: 75,
        sellableOnHandInventoryCost: { amount: 250000, currencyCode: "INR" },
        sellThroughRate: 0.65,
        vendorConfirmationRate: 0.95,
        averageVendorLeadTimeDays: 5,
        procurableProductOutOfStockRate: 0.08,
      },
      {
        asin: "B0ABC12345",
        startDate: "2026-12-15",
        endDate: "2026-12-15",
        sellableOnHandInventoryUnits: 999,
      },
    ],
  }, day);

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    asin: "B0ABC12345",
    sellable: 1250,
    unsellable: 25,
    open: 500,
    received: 800,
    aged: 150,
    unhealthy: 75,
    value: 250000,
    sellThrough: 0.65,
    confirmation: 0.95,
    lead: 5,
    outRate: 0.08,
  });

  assert.throws(() => normalizeReport({ reportSpecification: {}, inventoryByAsin: [] }, day));
  assert.throws(() => normalizeReport({
    reportSpecification: {
      reportType: "GET_VENDOR_INVENTORY_REPORT",
      marketplaceIds: [MARKETPLACE_IDS.IN.id],
    },
    inventoryByAsin: [
      { asin: "B0ABC12345", startDate: day, endDate: day },
      { asin: "B0ABC12345", startDate: day, endDate: day },
    ],
  }, day));
});
