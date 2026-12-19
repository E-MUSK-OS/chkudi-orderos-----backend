import test from "node:test";
import assert from "node:assert/strict";
import { buildDocument } from "../../src/modules/amazon/orders/vendorDocuments.js";
import { submitDocument } from "../../src/modules/amazon/orders/vendorOperations.js";
import { activityError, fetchActivity } from "../../src/modules/amazon/orders/vendorActivity.js";

const order = { purchaseOrderNumber: "PO1", orderDetails: {
  purchaseOrderDate: "2025-01-01T01:00:00Z", sellingParty: { partyId: "ABC" },
  shipToParty: { partyId: "XYZ" }, billToParty: { partyId: "PAY" },
  items: [{ itemSequenceNumber: "1", amazonProductIdentifier: "B123456789", netCost: { currencyCode: "INR", amount: "100.10" } }],
} };
const po = { poNumber: "PO1", amazonRevision: "r1", amazonState: "Partially accepted",
  items: [{ sequence: "1", packableQuantity: 3 }] };
const address = { name: "Example", street: "Main Road", city: "Ahmedabad", state: "GJ", pin: "380001", gstin: "123456789012345" };
const draft = { accountId: "vendor", revision: "r1", originId: "WH1", date: "2025-01-02T12:00", number: "DOC1",
  addresses: { origin: address, destination: address }, items: [{ sequence: "1", amount: 2, gst: "18", hsn: "1234" }] };
const asn = { ...draft, kind: "asn", mode: "SmallParcel", freight: "Prepaid", cartons: 1, bol: "BL1", tracking: "TR1" };
const invoice = { ...draft, kind: "invoice", total: "236.24", taxMode: "SGST", irn: "a".repeat(64) };

test("ASN uses PO identifiers and departure time, checks quantity, revision and freight", () => {
  const doc = buildDocument(order, po, asn);
  const s = doc.payload.shipmentConfirmations[0];
  assert.equal(s.shippedDate, "2025-01-02T06:30:00.000Z");
  assert.equal(s.shippedItems[0].itemDetails.purchaseOrderNumber, "PO1");
  assert.equal(s.shipFromParty.address.postalCode, address.pin);
  assert.equal(s.transportationDetails.carrierShipmentReferenceNumber, "TR1");
  assert.notEqual(doc.review, buildDocument(order, po, { ...asn, tracking: "other" }).review);
  for (const change of [{ revision: "r2" }, { freight: "Collect" }, { items: [{ sequence: "1", amount: 4 }] },
    { date: "2099-04-01T10:00" }, { date: "2025-02-31T12:00" }]) {
    assert.throws(() => buildDocument(order, po, { ...asn, ...change }));
  }
  assert.throws(() => buildDocument(order, { ...po, amazonState: "Pending acceptance" }, asn));
});

test("India invoice requires matching total, IRN, GSTIN and HSN, includes line and header taxes", () => {
  const doc = buildDocument(order, po, invoice).payload.invoices[0];
  assert.equal(doc.invoiceTotal.amount, "236.24");
  assert.equal(doc.items[0].itemSequenceNumber, 1);
  assert.equal(doc.billToParty.partyId, "PAY");
  assert.deepEqual(doc.taxDetails.map(t => [t.taxType, t.taxAmount.amount]), [["CGST","18.02"],["SGST","18.02"]]);
  assert.deepEqual(doc.taxDetails, doc.items[0].taxDetails);
  for (const change of [{ total: "1" }, { irn: "" }, { addresses: {} }, { items: [{ ...draft.items[0], hsn: "ABC" }] }]) {
    assert.throws(() => buildDocument(order, po, { ...invoice, ...change }));
  }
});

test("read shipment tracking, invoice status, payment and line pages using Amazon filters", async () => {
  const params = { from: "2025-01-02", to: "2025-01-03" };
  const amount = { currencyCode: "INR", currencyAmount: "99" };
  const fetch = (view, result) => fetchActivity("token", { ...params, view, paymentId: "A/B", nextToken: "n" },
    async (token, path, query) => {
      assert.equal(token, "token");
      if (view !== "shipments") assert.equal(query.marketplaceId, "A21TJRUUN4KGV");
      if (view === "lines") assert.ok(path.endsWith("/A%2FB"));
      if (view === "shipments") assert.equal(query.createdAfter, "2025-01-01T18:30:00.000Z");
      assert.equal(query.nextTokenForLineItems || query.nextToken, "n");
      return result;
    });
  const ship = await fetch("shipments", { payload: { shipments: [{ containers: [{ trackingNumber: "TR1" }] }], pagination: { nextToken: "more" } } });
  assert.equal(ship.rows[0].tracking, "TR1");
  assert.equal(ship.nextToken, "more");
  assert.equal((await fetch("invoices", { invoices: [{ invoiceStatus: "PARTIALLY_PAID" }] })).rows[0].status, "PARTIALLY_PAID");
  assert.equal((await fetch("payments", { remittances: [{ paymentAmount: amount }] })).rows[0].amount, "INR 99");
  assert.equal((await fetch("lines", { remittanceItems: [{ netAmountPaid: amount }] })).rows[0].paid, "INR 99");
  await assert.rejects(fetch("invoices", { errors: [{}] }));
  assert.match(activityError({ response: { status: 400, data: { errors: [{ details: "Check payee" }] } } }), /payee/);
});

test("submission claims guard duplicates, overages and unknown outcomes", async () => {
  const records = new Map();
  const db = { $transaction: fn => fn(db), amazonSyncLog: {
    findUnique: ({where}) => records.get(where.id), findMany: () => [...records.values()],
    create: ({data}) => records.set(data.id,data),
    update: ({where,data}) => Object.assign(records.get(where.id),data),
  } };
  const send = input => submitDocument(db, { marketplaceAccountId: "vendor", syncType: "VENDOR_ASN" }, "PO1", buildDocument(order,po,input),
    async () => ({ payload: { transactionId: "T1" } }));
  assert.equal((await send(asn)).status, "PROCESSING");
  await assert.rejects(send(asn), /already submitted/);
  await assert.rejects(send({ ...asn, number: "DOC2" }), /remaining/);
  records.clear();
  await assert.rejects(submitDocument(db, {marketplaceAccountId: "vendor",syncType: "VENDOR_ASN"}, "PO1", buildDocument(order,po,asn),
    async () => { throw Error("timeout"); }), /Unknown/);
  assert.equal([...records.values()][0].status, "UNKNOWN");
  await assert.rejects(send(asn), /already submitted/);
});
