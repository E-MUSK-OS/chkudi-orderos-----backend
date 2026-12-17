import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import prisma from "../../src/config/prisma.js";
import connect from "../../src/modules/amazon/auth/publicAmazon.routes.js";
import { encryptToken } from "../../src/modules/amazon/common/crypto.js";

test("Vendor permission denials return 403 without triggering the frontend's 5xx overlay", async t => {
  Object.assign(process.env, {
    AMAZON_PUBLIC_REDIRECT_URI: "https://example.com/settings/amazon",
    AMAZON_PUBLIC_VENDOR_APP_ID: "demo", AMAZON_PUBLIC_VENDOR_CLIENT_ID: "client",
    AMAZON_PUBLIC_VENDOR_CLIENT_SECRET: "secret", AMAZON_TOKEN_ENCRYPTION_KEY: "a".repeat(64),
  });
  const handler = connect.stack.find(layer => layer.route?.path === "/vendor-orders").route.stack[0].handle;
  const encryptedRefreshToken = encryptToken(JSON.stringify({
    kind: "VENDOR", appId: "demo", userId: "owner", accountId: "1", partnerId: "vendor", token: "test",
  }));
  const originalFindFirst = prisma.marketplaceAccount.findFirst;
  t.after(() => { prisma.marketplaceAccount.findFirst = originalFindFirst; });
  prisma.marketplaceAccount.findFirst = async () => ({
    id: "1", userId: "owner", sellerCode: "vendor", connection: { encryptedRefreshToken },
  });
  assert.notEqual(prisma.marketplaceAccount.findFirst, originalFindFirst);
  t.mock.method(axios, "post", async () => ({ data: { access_token: "test", expires_in: 3600 } }));
  let upstreamStatus = 403;
  t.mock.method(axios, "get", async () => {
    throw Object.assign(new Error("Amazon error"), { response: { status: upstreamStatus } });
  });
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  const read = program => handler({ user: { id: "owner" }, body: { id: "1", program } }, res);
  await read("DIRECT");
  assert.equal(res.code, 403);
  assert.match(res.body.message, /Direct Fulfillment/);
  await read("PROCUREMENT");
  assert.equal(res.code, 403);
  assert.match(res.body.message, /Purchase Orders/);
  upstreamStatus = 503;
  await read("DIRECT");
  assert.equal(res.code, 502);
});
