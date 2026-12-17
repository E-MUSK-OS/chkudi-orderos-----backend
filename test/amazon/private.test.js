import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { audit, probe, run, target } from "../../scripts/amazon-private-service.js";
import { decryptToken, encryptToken } from "../../src/modules/amazon/common/crypto.js";
import { normalizeAmazonError } from "../../src/modules/amazon/client/spApiClient.js";
import { redactSensitive } from "../../src/modules/amazon/common/logger.js";
import { createWebstoreSchema } from "../../src/validations/webstore.validation.js";

const secret = randomBytes(32).toString("hex");
Object.assign(process.env, { AMAZON_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  AMAZON_PRIVATE_SELLERS: "owner:SELLER1", AMAZON_LWA_CLIENT_ID: "mock", AMAZON_LWA_CLIENT_SECRET: secret });
const ids = { userId: "owner", sellerId: "SELLER1", accountId: "account" };
const india = "A21TJRUUN4KGV";
const entries = ["another", india].map(id => ({ marketplace: { id }, participation: { isParticipating: true } }));
const exchange = async () => ({ accessToken: secret });
const noop = () => {};
function fixture() {
  const writes = [];
  const account = { id: ids.accountId, sellerCode: ids.sellerId, userId: ids.userId, isActive: true,
    connectionStatus: "CONNECTED", updatedAt: new Date(), connection: null };
  const write = async args => { writes.push(args); return { id: account.id }; };
  const db = {
    user: { findFirst: async () => ({ id: ids.userId }) },
    marketplace: { findUnique: async () => ({ id: "amz", isActive: true }) },
    marketplaceAccount: {
      // Prisma omits scalar fields that were not requested in select.
      findMany: async ({ select }) => [Object.fromEntries(
        Object.entries(account).filter(([field]) => select[field])
      )],
      update: write, create: write,
    },
    marketplaceConnection: { findMany: async () => [], create: write, update: write },
    amazonSellerMarketplace: { upsert: write }, amazonSyncLog: { create: write },
    $transaction: async (fn, opts) => {
      assert.equal(opts.isolationLevel, "Serializable");
      try { return await fn(db); } catch (e) { writes.length = 0; throw e; }
    },
  };
  return { account, db, writes };
}

test("existing seller shortcuts only initialize an exact match and test without writing", async () => {
  const { db, writes, account } = fixture();
  db.marketplaceAccount.create = assert.fail;
  await run(db, "import-existing", {}, async () => secret, noop, async (value, seller, full) => {
    assert.ok(value === secret && seller === ids.sellerId && !full);
    return entries;
  });
  assert.equal(writes[0].where.id, account.id);
  account.connection = writes[1].data;
  const count = writes.length;
  await assert.rejects(run(db, "import-existing", {}, assert.fail, noop, assert.fail), /already exists/);
  await run(db, "test-existing", {}, assert.fail, noop, async (value, seller, full) => {
    assert.ok(value === secret && seller === ids.sellerId && full);
  });
  account.connectionStatus = "NOT_CONNECTED";
  await assert.rejects(run(db, "test-existing", {}, assert.fail, noop, assert.fail), /No active connection/);
  db.marketplaceAccount.findMany = async () => [];
  await assert.rejects(run(db, "import-existing", {}, assert.fail, noop, assert.fail), /No matching/);
  assert.equal(writes.length, count);
});

test("AES authenticated roundtrip, no fallback, unreadable and legacy audit", async () => {
  const key = process.env.AMAZON_TOKEN_ENCRYPTION_KEY;
  const encryptedRefreshToken = encryptToken(secret);
  assert.equal(decryptToken(encryptedRefreshToken), secret);
  assert.notEqual(encryptToken(secret), encryptedRefreshToken);
  const { db } = fixture();
  db.marketplaceConnection.findMany = async () => [{ encryptedRefreshToken }, { encryptedRefreshToken: "bad",
    credentials: { refreshToken: secret } }];
  assert.deepEqual(await audit(db), { connections: 2, readable: 1, unreadable: 1, legacy: 1, missing: 0 });
  await assert.rejects(run(db, "import", ids, noop, noop), /Audit/);
  try {
    delete process.env.AMAZON_TOKEN_ENCRYPTION_KEY;
    assert.throws(() => encryptToken(secret));
  } finally { process.env.AMAZON_TOKEN_ENCRYPTION_KEY = key; }
});

test("reject foreign, inactive, duplicate, wrong seller and unapproved targets", async () => {
  const { db, account } = fixture();
  for (const change of [{ sellerId: "OTHER" }, { userId: "other" }, { accountId: "new" }, { accountId: "other" }])
    await assert.rejects(target(db, { ...ids, ...change }));
  for (const rows of [[{ ...account, userId: "other" }], [{ ...account, isActive: false }],
    [account, account], [{ ...account, amazonSellerId: "WRONG" }], []]) {
    db.marketplaceAccount.findMany = async () => rows;
    await assert.rejects(target(db, ids));
  }
  db.user.findFirst = async () => null;
  await assert.rejects(target(db, { ...ids, accountId: "new" }));
});

test("new and existing account imports encrypt, pin India and log without secrets", async () => {
  for (const accountId of ["new", "account"]) {
    const { db, writes, account } = fixture();
    if (accountId === "new") db.marketplaceAccount.findMany = async () => [];
    else account.connection = { id: "prior", environment: "PRODUCTION", marketplaceRegion: "EU", updatedAt: new Date() };
    await run(db, "import", { ...ids, accountId }, async () => secret, noop, async () => entries);
    assert.equal(decryptToken(writes[1].data.encryptedRefreshToken), secret);
    assert.equal(writes[1].data.marketplaceRegion, "EU");
    assert.equal(writes[4].data.defaultMarketplaceId, india);
    assert.equal(writes[5].data.syncType, "AUTH_CONNECT");
    assert.ok(!JSON.stringify(writes).includes(secret));
  }
});

test("verification failures, changed ownership and participation failures never commit", async () => {
  const { db, account, writes } = fixture();
  const attempt = verify => run(db, "import", ids, async () => secret, noop, verify);
  await assert.rejects(attempt(async () => { throw new Error(); }));
  await assert.rejects(attempt(async () => { account.userId = "other"; return entries; }));
  account.userId = ids.userId;
  db.amazonSellerMarketplace.upsert = async () => { throw new Error(); };
  await assert.rejects(attempt(async () => entries));
  assert.equal(writes.length, 0);
});

test("India and seller-scoped authorization required", async () => {
  await assert.rejects(probe(secret, ids.sellerId, false, noop, async () => ({ payload: entries.slice(0, 1) }), exchange));
  await assert.rejects(probe(secret, ids.sellerId, false, noop, async () => ({ payload: entries }), exchange));
});

test("test mode performs only reads, tolerates empty pages, emits no secrets", async () => {
  const { db, account, writes } = fixture();
  account.connection = { environment: "PRODUCTION", status: "CONNECTED", marketplaceRegion: "EU",
    encryptedRefreshToken: encryptToken(secret) };
  const paths = [], messages = [];
  const get = async (_, path) => {
    paths.push(path);
    return [{ payload: entries }, { items: [] }, { payload: { Orders: [] } }, { orders: [] },
      { payload: { inventorySummaries: [] } }][paths.length - 1];
  };
  await run(db, "test", ids, assert.fail, msg => messages.push(msg), (...args) => probe(...args, get, exchange));
  assert.equal(paths.length, 5);
  assert.ok(paths[1].endsWith("/SELLER1"));
  assert.equal(writes.length, 0);
  assert.equal(messages.length, 7);
  assert.ok(!JSON.stringify(messages).includes(secret));
});

test("sanitize upstream errors, nested secrets and webstore inputs", () => {
  const err = normalizeAmazonError({ message: secret, response: { status: 403, data: { message: secret } } });
  const store = createWebstoreSchema.parse({ storeName: "demo", marketplaceName: "Amazon", refreshToken: secret });
  assert.ok(!JSON.stringify([err.message, store, redactSensitive({ nested: { encryptedRefreshToken: secret,
    clientSecret: secret, headers: { Authorization: secret } } })]).includes(secret));
});
import axios from "axios";

import { connectionAlert, executeSpApiRequest, getLwaAccessToken } from "../../src/modules/amazon/client/spApiClient.js";
import { disconnectAmazonAccount } from "../../src/modules/amazon/auth/amazonAuth.service.js";
import { isSellerApproved, assertApproved } from "../../src/modules/amazon/auth/privatePolicy.js";

test("status distinguishes a past sync denial from the API process's current approval", () => {
  assert.equal(isSellerApproved(ids.userId, ids.sellerId), true);
  assert.equal(isSellerApproved("other", ids.sellerId), false);
  assert.throws(() => assertApproved("other", ids.sellerId));
  const denied = connectionAlert(null, false);
  assert.match(denied, /not approved/);
  assert.match(connectionAlert("Order Sync Error: " + denied, true), /previous sync/);
  assert.equal(connectionAlert(null, true), null);
  assert.equal(connectionAlert(secret, true), "Amazon connection error");
});

test("SP-API sends bodyless Orders GETs and preserves JSON POST data after Axios transforms", async t => {
  const db = { marketplaceConnection: { findUnique: async () => ({
    marketplaceRegion: "EU", status: "CONNECTED", environment: "PRODUCTION", encryptedRefreshToken: encryptToken(secret),
    marketplaceAccount: { userId: ids.userId, amazonSellerId: ids.sellerId, isActive: true, connectionStatus: "CONNECTED",
      user: { isActive: true, isVerified: true }, marketplace: { marketplaceCode: "AMAZON", isActive: true } },
  }) } };
  t.mock.method(axios, "post", async () => ({ data: { access_token: "mock", expires_in: 3600 } }));
  const sent = [];
  const adapter = axios.defaults.adapter;
  t.after(() => { axios.defaults.adapter = adapter; });
  axios.defaults.adapter = async config => {
    sent.push(config);
    return { status: 200, data: {}, headers: {}, config };
  };
  const options = { marketplaceAccountId: "transport", path: "/orders/v0/orders", params: { MarketplaceIds: india } };
  await executeSpApiRequest(options, db);
  await executeSpApiRequest({ ...options, method: "get", data: null }, db);
  await executeSpApiRequest({ ...options, method: "GET", data: {} }, db);
  await executeSpApiRequest({ ...options, method: "POST", data: { example: true } }, db);
  assert.equal(sent.length, 4);
  for (const request of sent.slice(0, 3)) {
    assert.equal(request.data, undefined);
    assert.equal(request.headers.get("Content-Type"), undefined);
    assert.equal(request.params.MarketplaceIds, india);
  }
  assert.equal(sent[3].headers.get("Content-Type"), "application/json");
  assert.deepEqual(JSON.parse(sent[3].data), { example: true });
});

test("cached access is rechecked after rotation and disconnect", async t => {
  const c = { status: "CONNECTED", environment: "PRODUCTION", encryptedRefreshToken: encryptToken(secret),
    marketplaceAccount: { userId: ids.userId, amazonSellerId: ids.sellerId, isActive: true, connectionStatus: "CONNECTED",
      user: { isActive: true, isVerified: true }, marketplace: { marketplaceCode: "AMAZON", isActive: true } } };
  const db = { marketplaceConnection: { findUnique: async () => c } };
  let calls = 0;
  t.mock.method(axios, "post", async () => ({ data: { access_token: String(++calls), expires_in: 3600 } }));
  assert.equal(await getLwaAccessToken("account", db), "1");
  assert.equal(await getLwaAccessToken("account", db), "1");
  c.encryptedRefreshToken = encryptToken(secret);
  assert.equal(await getLwaAccessToken("account", db), "2");
  const originalKey = process.env.AMAZON_TOKEN_ENCRYPTION_KEY;
  try {
    process.env.AMAZON_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    await assert.rejects(getLwaAccessToken("account", db), error => {
      const diagnostic = normalizeAmazonError(error, "SP-API");
      assert.equal(diagnostic.statusCode, 503);
      assert.match(connectionAlert("Order Sync Error: " + diagnostic.message), /server encryption key/);
      assert.equal(connectionAlert(secret), "Amazon connection error");
      return true;
    });
  } finally {
    process.env.AMAZON_TOKEN_ENCRYPTION_KEY = originalKey;
  }
  c.status = "NOT_CONNECTED";
  await assert.rejects(getLwaAccessToken("account", db), /Inactive/);
  assert.equal(calls, 2);
});

test("disconnect clears stored credentials atomically and checks connection owner", async t => {
  const { db, account, writes } = fixture();
  account.connection = { userId: "other", id: "c" };
  db.marketplaceAccount.findFirst = async ({ where }) => {
    assert.equal(where.marketplace.marketplaceCode, "AMAZON");
    assert.equal(where.userId, ids.userId);
    return account;
  };
  await assert.rejects(disconnectAmazonAccount(ids.userId, ids.accountId, db), /unavailable/);
  assert.equal(writes.length, 0);
  account.connection.userId = ids.userId;
  await disconnectAmazonAccount(ids.userId, ids.accountId, db);
  assert.equal(writes[0].data.encryptedRefreshToken, null);
  assert.deepEqual(writes[0].data.credentials, {});
  assert.deepEqual(writes[0].data.tokenMetadata, {});
  assert.equal(writes[1].data.connectionStatus, "NOT_CONNECTED");
  assert.equal(writes[2].data.syncType, "AUTH_DISCONNECT");
});

test("rotation validates twice, verifies the write and leaves live configuration unchanged", async () => {
  const { db, writes } = fixture();
  const old = process.env.AMAZON_TOKEN_ENCRYPTION_KEY;
  const next = randomBytes(32).toString("hex");
  const row = { id: "original", updatedAt: new Date(), encryptedRefreshToken: encryptToken(secret) };
  db.marketplaceConnection.findMany = async () => [row];
  db.marketplaceConnection.update = async ({ data }) => { writes.push(data); return data; };
  const values = [next, old];
  await assert.rejects(run(db, "rotate-key", {}, async () => values.shift(), noop));
  assert.equal(writes.length, 0);
  await run(db, "rotate-key", {}, async () => next, noop);
  assert.equal(process.env.AMAZON_TOKEN_ENCRYPTION_KEY, old);
  assert.equal(decryptToken(writes[0].encryptedRefreshToken, next), secret);
  assert.throws(() => decryptToken(writes[0].encryptedRefreshToken));
});

test("real transport wrapper rejects LWA failure without leaking response content", async t => {
  t.mock.method(axios, "post", async () => { throw { response: { status: 400, data: { error: "invalid_grant", message: secret } } }; });
  await assert.rejects(probe(secret, ids.sellerId, false, noop), err =>
    err.revoked && err.status === 400 && !err.message.includes(secret));
});

test("production transport pins EU and India and uses the documented version-specific parameters", async t => {
  const calls = [];
  t.mock.method(axios, "post", async (url, body, options) => {
    assert.equal(url, "https://api.amazon.com/auth/o2/token");
    assert.equal(new URLSearchParams(body).get("grant_type"), "refresh_token");
    assert.equal(options.maxRedirects, 0);
    return { data: { access_token: "temporary", expires_in: 3600 } };
  });
  t.mock.method(axios, "get", async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://sellingpartnerapi-eu.amazon.com");
    assert.equal(options.headers["x-amz-access-token"], "temporary");
    assert.equal(options.maxRedirects, 0);
    calls.push([parsed.pathname, options.params]);
    const data = [{ payload: entries }, { items: [] }, { payload: { Orders: [] } },
      { orders: [] }, { payload: { inventorySummaries: [] } }][calls.length - 1];
    return { data };
  });
  await probe(secret, ids.sellerId, true, noop);
  assert.deepEqual(calls.map(c => c[0]), ["/sellers/v1/marketplaceParticipations",
    "/listings/2021-08-01/items/SELLER1", "/orders/v0/orders", "/orders/2026-01-01/orders", "/fba/inventory/v1/summaries"]);
  for (const [, params] of calls.slice(1)) assert.equal(params.marketplaceIds ?? params.MarketplaceIds, india);
  assert.equal(calls[2][1].CreatedAfter, calls[3][1].createdAfter);
  assert.equal(calls[3][1].includedData, "FULFILLMENT,PROCEEDS");
  assert.equal(calls[4][1].granularityId, india);
});

test("private mode blocks public OAuth and removes legacy webstore token test", async () => {
  const { default: auth } = await import("../../src/modules/amazon/auth/amazonAuth.routes.js");
  const { default: webstores } = await import("../../src/routes/webstore.routes.js");
  // Route imports can load a developer's public OAuth settings from .env.
  delete process.env.AMAZON_PUBLIC_REDIRECT_URI;
  for (const path of ["/login", "/callback", "/reconnect"]) {
    const route = auth.stack.find(layer => layer.route?.path === path).route;
    assert.equal(route.stack[0].handle({}, { sendStatus: code => code }), 404);
  }
  assert.ok(!webstores.stack.some(layer => layer.route?.path === "/test-spapi"));
});

test("setup check detects existing accounts without prompting, contacting Amazon or writing", async () => {
  const { db, writes } = fixture();
  const messages = [];
  await run(db, "check", {}, assert.fail, message => messages.push(message), assert.fail);
  assert.match(messages.at(-1), /existing account ID/);
  await assert.rejects(run(db, "import", { ...ids, accountId: "new" }, assert.fail, noop, assert.fail), /ineligible/);
  db.marketplaceAccount.findMany = async () => [];
  await run(db, "check", {}, assert.fail, message => messages.push(message), assert.fail);
  assert.match(messages.at(-1), /before using new/);
  assert.equal(writes.length, 0);
});

test("check distinguishes seller conflicts without exposing IDs or modifying data", async () => {
  const { db, account, writes } = fixture();
  for (const [rows, reason] of [
    [[account, account], /Multiple Amazon accounts/],
    [[{ ...account, userId: "foreign-owner", isActive: false }], /Workspace mismatch/],
    [[{ ...account, isActive: false }], /inactive/],
    [[{ ...account, amazonSellerId: "OTHERSELLER" }], /conflicts/],
    [[{ ...account, sellerCode: ids.sellerId.toLowerCase() }], /case mismatch/],
    [[{ ...account, connection: { environment: "SANDBOX" } }], /Existing connection/],
  ]) {
    db.marketplaceAccount.findMany = async () => rows;
    await assert.rejects(run(db, "check", {}, assert.fail, noop, assert.fail),
      error => reason.test(error.message) && !/foreign-owner|OTHERSELLER|SELLER1/.test(error.message));
  }
  assert.equal(writes.length, 0);
});
