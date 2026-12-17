import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import auth from "../../src/modules/amazon/auth/amazonAuth.routes.js";
import connect from "../../src/modules/amazon/auth/publicAmazon.routes.js";
import { publicConfig, startConsent } from "../../src/modules/amazon/auth/publicPolicy.js";

const api = "https://api.example.com/api/v1/amazon/auth/callback";
const settings = "https://example.com/dashboard/settings/amazon";
Object.assign(process.env, {
  AMAZON_OAUTH_REDIRECT_URI: api, AMAZON_PUBLIC_REDIRECT_URI: settings,
  AMAZON_PUBLIC_VENDOR_APP_ID: "demo", AMAZON_PUBLIC_VENDOR_CLIENT_ID: "client",
  AMAZON_PUBLIC_VENDOR_CLIENT_SECRET: "secret", AMAZON_TOKEN_ENCRYPTION_KEY: "a".repeat(64),
});
const callback = auth.stack.find(layer => layer.route?.path === "/callback").route.stack[0].handle;
const complete = connect.stack.find(layer => layer.route?.path === "/complete").route.stack[0].handle;

test("Vendor callback preserves consent and exchanges with the receiving URI", async t => {
  const { state, verifier } = startConsent(publicConfig("VENDOR"), "owner");
  const query = { state, spapi_oauth_code: "demo+&=", selling_partner_id: "vendor1",
    redirect_uri: "https://untrusted.example" };
  const target = callback({ query }, { set() {}, redirect: url => new URL(url) });
  const params = target.searchParams;
  assert.equal(target.origin + target.pathname, settings);
  assert.equal(params.has("redirect_uri"), false);
  assert.equal(params.get("spapi_oauth_code"), query.spapi_oauth_code);
  assert.equal(params.get("via_api"), "1");
  const exchanges = [];
  t.mock.method(axios, "post", async (_, body) => {
    exchanges.push(body.get("redirect_uri"));
    return { data: {} };
  });
  const body = { kind: "VENDOR", code: params.get("spapi_oauth_code"), state: params.get("state"),
    partnerId: params.get("selling_partner_id"), viaApi: true, verifier };
  const submit = fields => complete({ user: { id: "owner" }, body: fields }, { sendStatus: n => n });
  assert.equal(await submit({ ...body, verifier: "" }), 400);
  await submit(body);
  await submit({ ...body, viaApi: false });
  assert.deepEqual(exchanges, [api, settings]);
});

test("denial returns to settings without forwarding OAuth details", () => {
  const query = { error: "denied", spapi_oauth_code: "unused" };
  assert.equal(callback({ query }, { set() {}, redirect: url => url }),
    settings + "?error=authorization_failed");
});
