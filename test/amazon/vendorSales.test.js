import test from "node:test";
import assert from "node:assert/strict";
import { MARKETPLACE_IDS } from "../../src/modules/amazon/common/constants.js";
import { normalizeSalesReport, fetchDirectSales } from "../../src/modules/amazon/sales/vendorSalesReport.js";

test("normalizeSalesReport parses GET_VENDOR_SALES_REPORT rows and skips other days", () => {
  const day = "2026-12-13";
  const rows = normalizeSalesReport({
    reportSpecification: {
      reportType: "GET_VENDOR_SALES_REPORT",
      marketplaceIds: [MARKETPLACE_IDS.IN.id],
    },
    salesByAsin: [
      {
        asin: "B0ABC12345",
        startDate: day,
        endDate: day,
        orderedUnits: 120,
        orderedRevenue: { amount: 60000, currencyCode: "INR" },
        shippedUnits: 110,
        shippedRevenue: { amount: 55000, currencyCode: "INR" },
        shippedCogs: { amount: 40000, currencyCode: "INR" },
        customerReturns: 2,
      },
      {
        asin: "B0ABC12345",
        startDate: "2026-12-14",
        endDate: "2026-12-14",
        orderedUnits: 99,
      },
    ],
  }, day);

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    asin: "B0ABC12345",
    orderedUnits: 120,
    orderedRevenue: 60000,
    shippedUnits: 110,
    shippedRevenue: 55000,
    shippedCogs: 40000,
    customerReturns: 2,
  });
});

test("fetchDirectSales aggregates Direct Fulfillment orders and items", async () => {
  const mockRead = async () => ({
    orders: [
      {
        purchaseOrderNumber: "DF-1001",
        orderDetails: {
          orderDate: "2026-12-17T10:00:00Z",
          orderStatus: "NEW",
          items: [
            {
              buyerProductIdentifier: "B0ASIN1",
              vendorProductIdentifier: "SKU-1",
              orderedQuantity: { amount: 2 },
              netPrice: { amount: 500, currencyCode: "INR" },
            },
            {
              buyerProductIdentifier: "B0ASIN2",
              vendorProductIdentifier: "SKU-2",
              orderedQuantity: { amount: 1 },
              netPrice: { amount: 1200, currencyCode: "INR" },
            },
          ],
        },
      },
    ],
    pagination: {},
  });

  const result = await fetchDirectSales("token", 7, mockRead);
  assert.equal(result.summary.totalOrders, 1);
  assert.equal(result.summary.totalUnits, 3);
  assert.equal(result.summary.totalRevenue, 2200);
  assert.equal(result.items.length, 2);
  assert.equal(result.orders[0].poNumber, "DF-1001");
});
