import test from "node:test";
import assert from "node:assert/strict";
import { normalizePo } from "../../src/modules/amazon/orders/vendorPo.js";
import { attachStatuses } from "../../src/modules/amazon/orders/vendorStatus.js";
import {
  buildAcknowledgement,
  submitOnce,
  transactionResult,
} from "../../src/modules/amazon/orders/vendorAck.js";

const qty = (amount) => ({ amount, unitOfMeasure: "Cases", unitSize: 5 });
function orderFixture() {
  return {
    purchaseOrderNumber: "ABC12345",
    purchaseOrderState: "New",
    orderDetails: {
      purchaseOrderDate: "2026-12-01T00:00:00Z",
      sellingParty: { partyId: "V1" },
      items: ["1", "2"].map((seq) => ({
        itemSequenceNumber: seq,
        vendorProductIdentifier: "SKU" + seq,
        amazonProductIdentifier: "ASIN" + seq,
        orderedQuantity: qty(4),
        netCost: { amount: "125.25", currencyCode: "INR" },
      })),
    },
    vendorStatus: {
      purchaseOrderNumber: "ABC12345",
      purchaseOrderStatus: "OPEN",
      sellingParty: { partyId: "V1" },
      itemStatus: ["2", "1"].map((seq) => ({
        itemSequenceNumber: seq,
        buyerProductIdentifier: "ASIN" + seq,
        orderedQuantity: { orderedQuantity: qty(4) },
        acknowledgementStatus: {
          confirmationStatus: "UNCONFIRMED",
          acceptedQuantity: qty(0),
          rejectedQuantity: qty(0),
        },
      })),
    },
  };
}
const normalize = (o) => normalizePo(o, new Map());
function setup() {
  const order = orderFixture();
  const fresh = normalize(order);
  const po = { ...fresh, id: "local", userId: "u", storeId: "s", vendorAccountId: "a", status: "Uploaded" };
  const input = {
    confirm: po.poNumber,
    revision: po.amazonRevision,
    decisions: ["1", "2"].map((sequence) => ({ sequence, accepted: 20 })),
  };
  return { order, fresh, po, input };
}
test("paginated status joins PO and line identities and limits packing to accepted pieces", async () => {
  const o = orderFixture();
  const status = o.vendorStatus;
  delete o.vendorStatus;
  o.purchaseOrderState = "Acknowledged";
  for (const [idx, line] of status.itemStatus.entries()) {
    line.acknowledgementStatus = {
      confirmationStatus: idx ? "PARTIALLY_ACCEPTED" : "REJECTED",
      acceptedQuantity: qty(idx ? 3 : 0),
      rejectedQuantity: qty(idx ? 1 : 4),
    };
  }
  await attachStatuses("token", [o], { from: "2026-12-01", to: "2026-12-02" }, async (_, path, p) => {
    assert.equal(path, "/vendor/orders/v1/purchaseOrdersStatus");
    return p.nextToken
      ? { payload: { ordersStatus: [status] } }
      : { payload: { ordersStatus: [], pagination: { nextToken: "next" } } };
  });
  const po = normalize(o);
  assert.equal(po.amazonState, "Partially accepted");
  assert.deepEqual(
    po.items.map((i) => [i.acceptedQuantity, i.rejectedQuantity, i.packableQuantity]),
    [
      [15, 5, 15],
      [0, 20, 0],
    ],
  );
  o.purchaseOrderState = "Closed";
  assert.equal(normalize(o).items[0].packableQuantity, 0);
  o.purchaseOrderState = "Acknowledged";
  status.itemStatus[0].buyerProductIdentifier = "wrong";
  assert.equal(normalize(o).amazonState, "Status unavailable");
  assert.equal(normalize(o).items[0].packableQuantity, 0);
});
test("partial, accept-all and reject-all keep original prices, lines and units", () => {
  const { order, fresh, po, input } = setup();
  assert.equal(fresh.amazonState, "Pending acceptance");
  assert.equal(fresh.items[0].packableQuantity, 0);
  const build = () => buildAcknowledgement(po, order, fresh, input).acknowledgements[0].items;
  assert.ok(build().every((i) => i.itemAcknowledgements[0].acknowledgementCode === "Accepted"));
  Object.assign(input.decisions[0], { accepted: 15, reason: "TemporarilyUnavailable" });
  const lines = build();
  assert.equal(lines.length, 2);
  assert.equal(lines[0].netCost.amount, "125.25");
  assert.deepEqual(
    lines[0].itemAcknowledgements.map((i) => [i.acknowledgementCode, i.acknowledgedQuantity.amount]),
    [
      ["Accepted", 3],
      ["Rejected", 1],
    ],
  );
  for (const d of input.decisions) Object.assign(d, { accepted: 0, reason: "ObsoleteProduct" });
  assert.ok(build().every((i) => i.itemAcknowledgements[0].acknowledgementCode === "Rejected"));
});
test("missing confirmation, stale PO, bad quantities, missing reasons, duplicate and missing lines cannot submit", () => {
  const { order, fresh, po, input } = setup();
  for (const invalid of [
    { confirm: "" },
    { revision: "old" },
    { decisions: [] },
    { decisions: [input.decisions[0], input.decisions[0]] },
    ...[-1, 2, 25, 0].map((accepted) => ({ decisions: [{ sequence: "1", accepted }, input.decisions[1]] })),
  ]) {
    assert.throws(() => buildAcknowledgement(po, order, fresh, { ...input, ...invalid }));
  }
  order.purchaseOrderState = "Acknowledged";
  assert.throws(() => buildAcknowledgement(po, order, fresh, input));
});
test("duplicate submissions and ambiguous network retries cannot send a second acknowledgement", async () => {
  const { order, fresh, po, input } = setup();
  const payload = buildAcknowledgement(po, order, fresh, input);
  for (const timeout of [true, false]) {
    let log = null,
      calls = 0;
    const db = {
      $transaction: (fn) => fn(db),
      requestedPO: { findFirst: async () => po },
      amazonSyncLog: {
        findUnique: async () => log,
        create: async ({ data }) => {
          log = data;
        },
        update: async ({ data }) => Object.assign(log, data),
      },
    };
    const send = async () => {
      calls++;
      if (timeout) throw Error("timeout");
      return { payload: { transactionId: "TX-1" } };
    };
    if (timeout) await assert.rejects(submitOnce(db, po, payload, send), /unknown/);
    else assert.equal((await submitOnce(db, po, payload, send)).status, "PROCESSING");
    await assert.rejects(submitOnce(db, po, payload, send), /Already submitted/);
    assert.equal(calls, 1);
  }
});
test("only a matching Amazon transaction can resolve a pending submission", async () => {
  for (const [status, expected] of [
    ["Success", "SUCCESS"],
    ["Failure", "FAILED"],
    ["Processing", "PROCESSING"],
  ]) {
    const read = async () => ({ payload: { transactionStatus: { transactionId: "tx", status } } });
    assert.equal(await transactionResult("token", { details: { transactionId: "tx" } }, read), expected);
    await assert.rejects(transactionResult("token", { details: { transactionId: "foreign" } }, read));
  }
});
