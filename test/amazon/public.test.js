import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { encryptToken } from "../../src/modules/amazon/common/crypto.js";
import { publicConfig, startConsent, checkConsent, readPublicToken } from "../../src/modules/amazon/auth/publicPolicy.js";
import { vendorOrders } from "../../src/modules/amazon/orders/vendorOrders.js";
import { disconnectAmazonAccount } from "../../src/modules/amazon/auth/amazonAuth.service.js";
import { getLwaAccessToken } from "../../src/modules/amazon/client/spApiClient.js";
import axios from "axios";

process.env.AMAZON_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const config = { kind: "VENDOR", appId: "demo", redirect: "https://example.com/settings/amazon", beta: true };

test("private credentials cannot enable public sign-in", () => {
  assert.equal(publicConfig("SELLER", { AMAZON_LWA_CLIENT_ID: "private" }), null);
  assert.equal(publicConfig("VENDOR", {}), null);
  assert.equal(publicConfig("constructor", {}), null);
});

test("public seller sync uses its own LWA client and fails closed if disabled", async t => {
  Object.assign(process.env, {
    AMAZON_PUBLIC_SELLER_APP_ID: "seller-app", AMAZON_PUBLIC_SELLER_CLIENT_ID: "public-client",
    AMAZON_PUBLIC_SELLER_CLIENT_SECRET: "public-secret", AMAZON_PUBLIC_REDIRECT_URI: config.redirect,
    AMAZON_PRIVATE_SELLERS: "",
  });
  const account = { id: "shop", sellerCode: "partner", userId: "workspace", isActive: true,
    user: { isActive: true, isVerified: true }, marketplace: { marketplaceCode: "AMAZON", isActive: true },
    connectionStatus: "CONNECTED" };
  const connection = {
    userId: account.userId, marketplaceAccount: account, status: "CONNECTED", environment: "PRODUCTION",
    tokenMetadata: { source: "PUBLIC_OAUTH" },
    encryptedRefreshToken: encryptToken(JSON.stringify({ token: "example", accountId: account.id,
      partnerId: account.sellerCode, userId: account.userId, kind: "SELLER", appId: "seller-app" })),
  };
  const db = { marketplaceConnection: { findUnique: async () => connection } };
  t.mock.method(axios, "post", async (_, body) => {
    const params = new URLSearchParams(body);
    assert.equal(params.get("client_id"), "public-client");
    assert.equal(params.get("refresh_token"), "example");
    return { data: { access_token: "access", expires_in: 3600 } };
  });
  assert.equal(await getLwaAccessToken(account.id, db), "access");
  delete process.env.AMAZON_PUBLIC_SELLER_CLIENT_ID;
  await assert.rejects(getLwaAccessToken(account.id, db));
});

test("OAuth state binds workspace, app, browser and account type", () => {
  const pending = startConsent(config, "one");
  const url = new URL(pending.url);
  assert.equal(url.host, "www.vendorcentral.in");
  assert.equal(url.searchParams.get("version"), "beta");
  assert.equal(url.searchParams.get("state"), pending.state);
  assert.ok(!pending.url.includes(pending.verifier));
  assert.ok(checkConsent(config, "one", pending));
  assert.ok(!checkConsent(config, "two", pending));
  assert.ok(!checkConsent({ ...config, kind: "SELLER" }, "one", pending));
  assert.ok(!checkConsent({ ...config, appId: "other" }, "one", pending));
  assert.ok(!checkConsent(config, "one", { ...pending, verifier: "a".repeat(64) }));
  assert.ok(!checkConsent(config, "one", { ...pending, state: pending.state + "0" }));
  assert.equal(new URL(startConsent({ ...config, kind: "SELLER" }, "one").url).host, "sellercentral.amazon.in");
});

test("encrypted grants cannot move between accounts or kinds", () => {
  const account = { id: "1", userId: "user", sellerCode: "vendor" };
  const connection = { encryptedRefreshToken: encryptToken(JSON.stringify({
    kind: "VENDOR", appId: "demo", accountId: "1", userId: "user", partnerId: "vendor", token: "test",
  })) };
  assert.equal(readPublicToken(config, account, connection), "test");
  assert.throws(() => readPublicToken(config, { ...account, id: "2" }, connection));
  assert.throws(() => readPublicToken({ ...config, kind: "SELLER" }, account, connection));
});

test("both Vendor APIs paginate, omit customer details and distinguish errors from zero", async () => {
  for (const program of ["DIRECT", "PROCUREMENT"]) {
    let pages = 0;
    const result = await vendorOrders("test", program, async (_, path, params) => {
      assert.equal(path.includes("directFulfillment"), program === "DIRECT");
      assert.equal(params.includeDetails, false);
      assert.equal(Date.parse(params.createdBefore) - Date.parse(params.createdAfter), 604800000);
      assert.equal(params.nextToken, pages ? "more" : undefined);
      const body = { orders: [{ purchaseOrderNumber: "PO" + ++pages, customer: "hidden" }],
        pagination: pages === 1 ? { nextToken: "more" } : {} };
      return program === "DIRECT" ? body : { payload: body };
    });
    assert.deepEqual(result, { numbers: ["PO1", "PO2"], truncated: false });
    await assert.rejects(vendorOrders("test", program, async () => ({})));
  }
});

test("Vendor disconnect is scoped to owner and preserves reconnect metadata", async () => {
  const writes = [];
  const db = {
    $transaction: fn => fn(db),
    marketplaceAccount: {
      findFirst: ({ where }) => {
        assert.equal(where.userId, "owner");
        assert.equal(where.marketplace.marketplaceCode, "AMAZON_VENDOR");
        return { id: "vendor", connection: { userId: "owner", tokenMetadata: { source: "PUBLIC_OAUTH" } } };
      },
      update: () => {},
    },
    marketplaceConnection: { update: ({ data }) => writes.push(data) },
    amazonSyncLog: { create: () => {} },
  };
  await assert.rejects(disconnectAmazonAccount("owner", "vendor", db, false, "VENDOR"));
  await disconnectAmazonAccount("owner", "vendor", db, true, "VENDOR");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].encryptedRefreshToken, null);
  assert.equal(writes[0].tokenMetadata.source, "PUBLIC_OAUTH");
});
