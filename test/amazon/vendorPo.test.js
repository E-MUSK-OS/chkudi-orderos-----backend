import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogIndex,
  fetchOrders,
  normalizePo,
  importState,
} from "../../src/modules/amazon/orders/vendorPo.js";
import { processOrders, poHandler } from "../../src/modules/amazon/orders/vendorPoSync.js";

function fixture() {
  return {
    purchaseOrderNumber: "PO1",
    purchaseOrderState: "New",
    orderDetails: {
      purchaseOrderDate: "2026-01-01T20:00:00Z",
      sellingParty: { partyId: "V1" },
      shipToParty: { partyId: "FC1", address: { name: "excluded" } },
      items: [
        {
          vendorProductIdentifier: "vsku",
          amazonProductIdentifier: "asin",
          itemSequenceNumber: "1",
          orderedQuantity: { unitOfMeasure: "Cases", amount: 2, unitSize: 10 },
          netCost: { amount: "12.35", currencyCode: "INR" },
        },
      ],
    },
  };
}

test("Amazon PO query splits IST ranges, follows pagination, deduplicates and supports exact lookup", async () => {
  const calls = [];
  const orders = await fetchOrders(
    "token",
    { from: "2026-01-01", to: "2026-01-09", vendorCode: "V1" },
    async (_, path, params) => {
      calls.push(params);
      return {
        payload: { orders: [fixture()], pagination: calls.length === 1 ? { nextToken: "more" } : {} },
      };
    },
  );
  assert.equal(orders.length, 1);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].createdAfter, "2025-12-31T18:30:00.000Z");
  assert.equal(calls[1].nextToken, "more");
  assert.equal(calls[2].createdBefore, "2026-01-09T18:30:00.000Z");
  assert.equal(calls[2].includeDetails, true);
  assert.equal(calls[2].orderingVendorCode, "V1");
  assert.deepEqual(
    await fetchOrders("token", { number: "PO1" }, async (_, path) => {
      assert.equal(path, "/vendor/orders/v1/purchaseOrders/PO1");
      return { payload: fixture() };
    }),
    orders,
  );
  await assert.rejects(fetchOrders("token", { number: "../" }), /Invalid PO/);
  await assert.rejects(fetchOrders("token", { from: "2026-01-01", to: "2026-03-01" }), /31 days/);
});

test("cases become pieces, local master data enriches SKU, addresses stay out of PO", () => {
  const order = fixture();
  const product = { sku: "LOCAL", asin: "ASIN", hsnCode: "123", gstRate: 5, productName: "Example" };
  const po = normalizePo(order, catalogIndex([product], []));
  assert.equal(po.poDate, "2026-01-02");
  assert.equal(po.totalQuantity, 20);
  assert.equal(po.totalAmount, 247);
  assert.equal(po.items[0].sku, "LOCAL");
  assert.equal(po.items[0].hsn, "123");
  assert.equal(po.items[0].scannedQuantity, 0);
  assert.ok(!JSON.stringify(po).includes("excluded"));
  assert.equal(normalizePo(order, new Map()).items[0].rawData.Mapping, "Unmapped SKU");
  delete order.orderDetails.items[0].orderedQuantity.unitSize;
  assert.throws(() => normalizePo(order, new Map()), /quantities/);
});

test("preview, import, repeat, quantity review, scan lock, cross-store mapping and Excel collisions", async () => {
  const saved = [];
  const links = [];
  const db = {
    webstore: {
      findFirst: async ({ where }) =>
        where.userId === "u" ? { storeName: "A", marketplaceName: "Amazon" } : null,
    },
    vendorPoLink: { findMany: async () => links },
    requestedPO: {
      findMany: async () => saved,
      create: async ({ data }) => saved.push(data),
      update: async ({ data }) => Object.assign(saved[0], data),
    },
  };
  const input = { storeId: "s", accountId: "a" };
  const order = fixture();
  const run = (selection, auto = false) =>
    processOrders(db, "u", { ...input, selection }, [order], new Map(), auto);
  const preview = await run();
  assert.equal(saved.length, 0);
  assert.equal((await run(preview.rows)).created, 1);
  assert.equal((await run(preview.rows)).created, 0);
  assert.equal(saved.length, 1);
  assert.equal((await run()).rows[0].state, "Imported");
  order.orderDetails.items[0].orderedQuantity.amount = 3;
  const revised = await run();
  assert.equal(revised.rows[0].state, "Changed");
  assert.equal((await run(preview.rows)).updated, 0);
  assert.equal((await run(revised.rows)).updated, 1);
  assert.equal(saved[0].totalQuantity, 30);
  saved[0].items[0].scannedQuantity = 1;
  order.orderDetails.items[0].orderedQuantity.amount = 4;
  assert.equal((await run()).rows[0].state, "Locked");
  assert.equal(importState({ storeId: "s" }, saved[0], "s", "a"), "Duplicate");
  links.push({ accountId: "a", storeId: "other", vendorCode: "V1" });
  assert.equal((await run()).rows[0].state, "Other store");
  await assert.rejects(run(undefined, true), /Link changed/);
  await assert.rejects(processOrders(db, "other", input, [], new Map(), false), /active webstore/);
  links[0].storeId = "s";
  links[0].autoSync = true;
  input.vendorCode = "V1";
  await run(undefined, true);
  assert.equal(saved[0].amazonState, "Review required");
  assert.equal(saved[0].items[0].scannedQuantity, 1);
  order.purchaseOrderState = "Closed";
  await run(undefined, true);
  assert.equal(saved[0].amazonState, "Closed");
  assert.equal(saved[0].items[0].scannedQuantity, 1);
});

test("automatic imports include acknowledged and new POs only for the linked vendor", async () => {
  const input = { storeId: "s", accountId: "a", vendorCode: "V1", autoSync: true };
  const saved = [];
  const db = {
    webstore: { findFirst: async () => ({ storeName: "Test" }) },
    vendorPoLink: { findMany: async () => [input] },
    requestedPO: { findMany: async () => saved, create: async ({ data }) => saved.push(data) },
  };
  const order = fixture();
  const run = () => processOrders(db, "u", input, [order], new Map(), true);
  order.orderDetails.sellingParty.partyId = "V2";
  assert.equal((await run()).created, 0);
  order.orderDetails.sellingParty.partyId = "V1";
  order.purchaseOrderState = "Acknowledged";
  assert.equal((await run()).created, 1);
  order.purchaseOrderNumber = "PO2";
  order.purchaseOrderState = "New";
  assert.equal((await run()).created, 1);
  assert.equal((await run()).created, 0);
  assert.equal(saved.length, 2);
});

test("upstream permissions and rate limits stay local to the PO panel", async () => {
  for (const [status, expected] of [
    [403, 403],
    [429, 422],
  ]) {
    const handler = poHandler(async () => {
      throw Object.assign(new Error("private"), { response: { status } });
    });
    await handler(
      { user: { id: "u" } },
      {
        status(code) {
          assert.equal(code, expected);
          return this;
        },
        json(body) {
          assert.ok(!body.message.includes("private"));
        },
      },
    );
  }
});
