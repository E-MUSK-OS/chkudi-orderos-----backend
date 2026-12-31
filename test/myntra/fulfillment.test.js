import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

let db, upstream, calls, sync, rejectUpdate;
const clone = structuredClone;
const prisma = {
  async $transaction(run) {
    const before = clone(db);
    try { return await run(this); }
    catch (err) { db = before; throw err; }
  },
  $executeRaw: async () => 1,
  myntraOrder: {
    findUnique: async ({ where }) => clone(db.orders[where.userId_sellerOrderId?.sellerOrderId ?? where.id]),
    async upsert({ where, create, update }) {
      const id = where.userId_sellerOrderId.sellerOrderId;
      db.orders[id] = db.orders[id] ? { ...db.orders[id], ...update } :
        { id, createdAt: new Date(), picklistId: null, ...create };
      return clone(db.orders[id]);
    },
    async update({ where, data }) {
      if (rejectUpdate) throw new Error("write failed");
      const row = db.orders[where.id];
      for (const key of Object.keys(where)) assert.equal(row[key], where[key]);
      return clone(Object.assign(row, data));
    },
  },
  myntraPicklist: {
    async create({ data }) { db.lists.push(data); return clone(data); },
    async update({ where, data }) {
      const list = db.lists.find(l => l.picklistId === where.picklistId);
      list.orderCount++;
      list.totalQuantity += data.totalQuantity.increment;
      return clone(list);
    },
  },
  tag: {
    findMany: async () => db.tags.filter(t => t.status === "AVAILABLE"),
    async updateMany({ data }) { Object.assign(db.tags[0], data); return { count: 1 }; },
  },
};

// Load the real service with isolated adapters. Never load .env or contact a seller.
globalThis.myntraTestDb = prisma;
globalThis.recordStock = input => sync.push(input);
const mocks = {
  "../config/prisma.js": "export default globalThis.myntraTestDb",
  "../socket/socket.js": "export const getIO = () => null",
  "./omnichannelInventory.service.js": "export const syncOrderStockFromDefaultWarehouse = globalThis.recordStock",
  "./marketplaceAccount.service.js": `
    export const getValidMyntraConnection = async (userId, id) => ({
      account: { id }, gateway: 'https://example.invalid', accessToken: id
    });
    export const refreshMyntraToken = () => { throw Error() };`,
};
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (Object.hasOwn(mocks, specifier)) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[specifier]) };
  return next(specifier, context);
} });
const service = await import("../../src/services/myntraOrder.service.js");
hooks.deregister();

function seed(key = "one", account = "sellerA", model = "PPMP", codes = ["WP"]) {
  const warehouse = "MYNTRA-76295";
  const lines = codes.map((status_code, i) => ({ orderLineId: 11643012905 + i, warehouse,
    status_code, onHold: false, packetId: null, sku: "SKU" + i }));
  upstream[key] = { sellerOrderId: key, businessModel: model, eventName: "RELEASE_READY_FOR_SELLER",
    status: "success", statusType: "SUCCESS", orderLineEntries: lines };
  db.orders[key] = { id: key, userId: "u", sellerOrderId: key, marketplaceAccountId: account,
    warehouse, status: "OPEN", picklistId: null, onHold: false, orderLineIds: clone(lines), itemsCount: codes.length };
  return lines;
}
const pick = (...sellerOrderIds) => service.updateMyntraOrdersStatusService("u", { targetStatus: "PICKING", sellerOrderIds });
const processOrders = () => service.processMyntraPickingService("u", { sellerOrderIds: ["one"], tagLoopId: "loop" });
let failShip, failAccept;
beforeEach(() => {
  db = { orders: {}, lists: [], tags: [{ tagNumber: "T1", status: "AVAILABLE" }] };
  upstream = {}; sync = []; calls = []; rejectUpdate = failShip = failAccept = false;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    const body = options.body && JSON.parse(options.body);
    calls.push({ path, body, account: options.headers.access_token });
    const key = path.split("/")[4];
    if (path === "/partner/v4/packet/packet") {
      const order = clone(upstream.one);
      order.status = "PACKED";
      return Response.json(order);
    }
    if (path.includes("/packet/")) return new Response("%PDF-1.4 %%EOF");
    if (options.method === "GET") {
      if (!upstream[key]) throw new Error("sensitive upstream data");
      return Response.json(upstream[key]);
    }
    if (path.endsWith("/accept")) {
      if (failAccept) return Response.json({ statusType: "ERROR" });
      upstream[key].orderLineEntries[0].status_code = "WP";
    }
    if (path.endsWith("/readyToDispatch/")) {
      const order = upstream.one;
      order.packetId = "packet";
      order.trackingNumber = "tracking";
      for (const line of order.orderLineEntries) Object.assign(line, { status_code: "PK", packetId: "packet" });
      return Response.json({ statusType: "SUCCESS", packetId: "packet", trackingNumber: "tracking" });
    }
    if (failShip) return Response.json({ statusType: "ERROR", statusCode: 8016 }, { status: 400 });
    return Response.json({ statusType: "SUCCESS" });
  };
});

test("PPMP WP uses only seller GET, including replay", async () => {
  seed();
  const first = await pick("one", "one");
  const second = await pick("one");
  assert.deepEqual(first.picklistAssignments, second.picklistAssignments);
  assert.equal(db.orders.one.status, "PICKING");
  assert.equal(db.lists.length, 1);
  assert.deepEqual(calls.map(c => c.path), Array(2).fill("/partner/v4/order/one"));
  upstream.one.orderLineEntries[0].onHold = true;
  await assert.rejects(pick("one"));
});

test("missing model with fresh WP lines uses the shared flow through dispatch", async () => {
  seed("one", "sellerA", "PPMP", ["WP", "WP"]);
  delete upstream.one.businessModel;
  delete upstream.one.eventName;
  const first = await pick("one");
  assert.deepEqual((await pick("one")).picklistAssignments, first.picklistAssignments);
  assert.equal(db.lists.length, 1);
  assert.equal((await processOrders()).processedCount, 1);
  assert.equal(calls.some(c => c.path.endsWith("/accept")), false);
});

test("blank model does not contradict a nested PPMP value", async () => {
  seed();
  upstream.one.businessModel = " ";
  upstream.one.orderEntry = { business_model: " ppmp " };
  await pick("one");
  assert.equal(db.orders.one.rawPayload.businessModel, "PPMP");
  assert.equal(calls.length, 1);
});

test("conflicting models still block WP", async () => {
  seed();
  db.orders.one.rawPayload = { businessModel: "OMNI" };
  await assert.rejects(pick("one"), /disagree/);
  assert.equal(db.lists.length, 0);
});

for (const change of [{ status_code: "AP" }, { status_code: "UNKNOWN" }, { onHold: true },
  { packetId: "packed" }, { warehouse: "other" }, { orderLineId: null }]) {
  test("missing model still blocks invalid mixed orders " + JSON.stringify(change), async () => {
    const lines = seed("one", "sellerA", "PPMP", ["WP", "WP"]);
    delete upstream.one.businessModel;
    Object.assign(lines[1], change);
    await assert.rejects(pick("one"));
    assert.equal(calls.length, 1);
    assert.equal(db.lists.length, 0);
  });
}

test("Omni accepts AP only and confirms all lines before picking", async () => {
  seed("one", "sellerB", "OMNI", ["AP", "WP"]);
  await pick("one");
  await pick("one");
  assert.deepEqual(calls.filter(c => c.body).map(c => c.body.orderLineEntries), [[{ orderLineId: "11643012905" }]]);
  assert.equal(db.lists[0].totalQuantity, 2);
  assert.ok(calls.every(c => c.account === "sellerB"));
});

test("failed or partial Accept does not allocate", async () => {
  seed("one", "sellerB", "OMNI", ["AP", "AP"]);
  failAccept = true;
  await assert.rejects(pick("one"));
  failAccept = false;
  await assert.rejects(pick("one"));
  assert.equal(db.lists.length, 0);
});

for (const bad of [{ onHold: true }, { status_code: "CANCELLED" }, { status_code: "PK" },
  { status_code: "SH" }, { status_code: "AP" }, { status_code: "?" }, { status_code: "" },
  { orderLineId: null }, { warehouse: "foreign" }, { packetId: "packet" }]) {
  test("reject whole mixed order " + JSON.stringify(bad), async () => {
    Object.assign(seed("one", "sellerA", "PPMP", ["WP", "WP"])[1], bad);
    await assert.rejects(pick("one"));
    assert.equal(calls.length, 1);
    assert.equal(db.lists.length, 0);
  });
}

test("seller isolation, grouping and upstream failures", async () => {
  seed(); seed("two", "sellerB"); seed("three"); seed("four");
  delete upstream.four;
  const result = await pick("one", "two", "three", "four");
  assert.equal(result.updatedCount, 3);
  assert.deepEqual(calls.map(c => c.account), ["sellerA", "sellerB", "sellerA", "sellerA"]);
  assert.equal(db.lists.length, 2);
  assert.equal(db.lists[0].orderCount, 2);
  assert.equal(db.orders.four.status, "OPEN");
  assert.doesNotMatch(result.failures[0].message, /sensitive/);
  await assert.rejects(pick("four"));
});

test("transaction rolls back list when assignment fails", async () => {
  seed(); rejectUpdate = true;
  await assert.rejects(pick("one"));
  assert.equal(db.lists.length, 0);
});

test("reject missing account, unknown model, mismatched upstream ID and error envelopes", async () => {
  seed();
  db.orders.one.marketplaceAccountId = null;
  await assert.rejects(pick("one"));
  assert.equal(calls.length, 0);
  for (const overrides of [{ businessModel: "other" }, { sellerOrderId: "two" },
    { statusType: "ERROR" }, { onHold: true }, { status: "CANCELLED" }]) {
    seed();
    Object.assign(upstream.one, overrides);
    await assert.rejects(pick("one"));
  }
  assert.equal(db.lists.length, 0);
});

test("a caller cannot bypass picking via dispatch or supply a tracking number", async () => {
  seed();
  for (const targetStatus of ["DISPATCH", "TRANSIT"]) {
    await assert.rejects(service.updateMyntraOrdersStatusService("u", {
      sellerOrderIds: ["one"], targetStatus, trackingByOrderId: { one: "other" },
    }));
  }
  await assert.rejects(service.acceptMyntraOrderService("u", { sellerOrderId: "one" }));
  assert.equal(calls.some(c => c.body), false);
  assert.equal(db.lists.length, 0);
});

test("RTD never falls back to stored lines or omits required tags", async () => {
  seed()[0].tagloopRequired = true;
  await pick("one");
  await assert.rejects(service.processMyntraPickingService("u", { sellerOrderIds: ["one"] }));
  delete upstream.one;
  await assert.rejects(processOrders());
  assert.equal(db.orders.one.status, "PICKING");
  assert.equal(calls.some(c => c.body), false);
});

test("seller invoice amounts are required per line", async () => {
  seed("one", "sellerA", "PPMP", ["WP", "WP"]);
  await pick("one");
  await assert.rejects(service.processMyntraPickingService("u", {
    sellerOrderIds: ["one"], sellerInvoice: { invoiceNumber: "invoice" },
  }));
  assert.equal(calls.some(c => c.body), false);
});

test("cancellation is terminal and replays restore once", async () => {
  seed(); delete db.orders.one;
  const save = () => service.upsertMyntraOrderFromPayload("u", "sellerA", upstream.one);
  await save();
  upstream.one.orderLineEntries[0].status_code = "CANCELLED";
  await save(); await save();
  upstream.one.orderLineEntries[0].status_code = "WP";
  assert.equal((await save()).status, "CANCELLED");
  await assert.rejects(pick("one"));
  assert.deepEqual(sync.map(s => s.mode), ["DEDUCT", "RESTORE"]);
});

test("PPMP fetch and webhook replay preserve picking and stock claim", async () => {
  seed(); delete db.orders.one;
  const save = () => service.upsertMyntraOrderFromPayload("u", "sellerA", upstream.one);
  assert.equal((await save()).status, "OPEN");
  await pick("one");
  await service.handleMyntraWebhookService("on-hold", { sellerOrderId: "one" },
    { userId: "u", marketplaceAccountId: "sellerA" });
  assert.equal(db.orders.one.status, "PICKING");
  assert.equal(db.orders.one.onHold, true);
  upstream.one.omnichannelStockSynced = false;
  await save(); await save();
  assert.equal(db.orders.one.status, "PICKING");
  assert.deepEqual(sync.map(s => s.mode), ["DEDUCT"]);
  await assert.rejects(service.upsertMyntraOrderFromPayload("u", "sellerB", upstream.one));
});

test("RTD rejection reports only safe partner codes and rolls back TagLoop usage", async () => {
  seed()[0].tagloopRequired = true;
  await pick("one");
  const original = globalThis.fetch;
  globalThis.fetch = (url, options) => url.endsWith("/readyToDispatch/")
    ? Response.json({ statusType: "ERROR", statusCode: "8247", statusMessage: "private data" }, { status: 400 })
    : original(url, options);
  await assert.rejects(processOrders(), error => {
    assert.match(error.message, /Ready to Dispatch .*HTTP 400, Myntra 8247/);
    assert.doesNotMatch(error.message, /private data/);
    return true;
  });
  assert.equal(db.tags[0].status, "AVAILABLE");
  assert.equal(db.orders.one.status, "PICKING");
});

test("Omni RTD includes the validated store", async () => {
  seed("one", "sellerB", "OMNI");
  await pick("one");
  await processOrders();
  const rtd = calls.find(c => c.path.endsWith("/readyToDispatch/"));
  assert.equal(rtd.body.warehouse, "MYNTRA-76295");
  assert.equal(rtd.account, "sellerB");
});

test("RTD sends per-line tags, resumes RTS without another RTD and fetches packet PDFs", async () => {
  seed("one", "sellerA", "PPMP", ["WP", "WP"])[1].tagloopRequired = true;
  await pick("one");
  failShip = true;
  await assert.rejects(processOrders(), /Ready to Ship .*Myntra 8016/);
  assert.equal(db.orders.one.status, "DISPATCH");
  failShip = false;
  const { processedOrders } = await processOrders();
  await processOrders();
  assert.equal(db.orders.one.status, "TRANSIT");
  const requests = calls.filter(c => c.path.endsWith("/readyToDispatch/"));
  assert.equal(requests.length, 1);
  assert.equal(Object.hasOwn(requests[0].body, "warehouse"), false);
  assert.equal(calls.find(c => c.path.endsWith("/readyToShip")).body, undefined);
  assert.deepEqual(requests[0].body.orderLineEntries.map(l => l.tagLoopId), [undefined, "T1"]);
  assert.equal(processedOrders[0].shippingLabelDocument.contentType, "application/pdf");
  assert.ok(processedOrders[0].invoiceDocument.base64);
});

for (const state of ["SHIPPED", "PACKED", "LOST", "mismatch", "unavailable"]) {
  test("RTS HTTP 500 verifies the same packet without repeating the PUT - " + state, async () => {
    seed()[0].tagloopRequired = true;
    await pick("one");
    const original = globalThis.fetch;
    let attempts = 0;
    globalThis.fetch = async (url, options) => {
      if (url.endsWith("/readyToShip")) {
        attempts++;
        return new Response("sensitive upstream content", { status: 500 });
      }
      if (url.endsWith("/packet/packet")) {
        assert.equal(options.headers.access_token, "sellerA");
        if (state === "unavailable") throw new Error("private");
        const packet = clone(upstream.one);
        packet.status = state === "mismatch" ? "SHIPPED" : state;
        packet.orderLineEntries[0].status_code = packet.status;
        if (state === "mismatch") packet.trackingNumber = "different";
        return Response.json(packet);
      }
      return original(url, options);
    };
    if (state === "SHIPPED") {
      await processOrders();
      assert.equal(db.orders.one.status, "TRANSIT");
    } else {
      await assert.rejects(processOrders(), e => {
        assert.equal(e.statusCode, 502);
        assert.match(e.message, /HTTP 500.*RTD is saved/);
        assert.doesNotMatch(e.message, /private|sensitive/);
        return true;
      });
      assert.equal(db.orders.one.status, "DISPATCH");
    }
    assert.equal(attempts, 1);
    assert.equal(db.tags[0].status, "USED");
    assert.equal(calls.filter(c => c.path.endsWith("/readyToDispatch/")).length, 1);
  });
}

test("retry checks the packet before another RTS even if order GET still reports packed", async () => {
  seed();
  await pick("one");
  failShip = true;
  await assert.rejects(processOrders());
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/packet/packet")) {
      const packet = clone(upstream.one);
      packet.status = "Shipped";
      packet.orderLineEntries[0].status_code = "SH";
      return Response.json(packet);
    }
    return original(url, options);
  };
  await processOrders();
  assert.equal(db.orders.one.status, "TRANSIT");
  assert.equal(calls.filter(c => c.path.endsWith("/readyToShip")).length, 1);
});
