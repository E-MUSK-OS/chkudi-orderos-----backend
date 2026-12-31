import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { snapdealRouter } from "../../src/modules/snapdeal/routes.js";
import {
  authorizationUrl,
  config,
  decrypt,
  encrypt,
  identity,
  profile,
} from "../../src/modules/snapdeal/client.js";

Object.assign(process.env, {
  SNAPDEAL_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  SNAPDEAL_BACKEND_ORIGIN: "https://backend.example.org",
  SNAPDEAL_SANDBOX_APP_ID: "app",
  SNAPDEAL_SANDBOX_CLIENT_ID: "partner",
  SNAPDEAL_SANDBOX_X_AUTH_TOKEN: "fixture",
});
const cfg = config("sandbox");
const email = "seller@example.org";

test("partner and seller credentials stay on the correct gateway", async () => {
  assert.equal(config("production", {}), null);
  const prod = config("production", {
    ...process.env,
    SNAPDEAL_PRODUCTION_APP_ID: "live",
    SNAPDEAL_PRODUCTION_CLIENT_ID: "partner2",
    SNAPDEAL_PRODUCTION_X_AUTH_TOKEN: "fixture2",
  });
  assert.equal(new URL(authorizationUrl(prod, "state")).hostname, "authorize.snapdeal.com");
  for (const current of [cfg, prod]) {
    let call;
    const result = await profile(current, "sample", identity(current, email), async (url, options) => {
      call = { url, options };
      return Response.json({ payload: { emailId: email.toUpperCase(), companyName: "Example" } });
    });
    assert.equal(call.url, current.gateway + "/seller-api/seller/profile");
    assert.equal(call.options.redirect, "error");
    assert.deepEqual(call.options.headers, {
      clientId: current.clientId,
      "X-Auth-Token": current.partnerToken,
      "X-Seller-AuthZ-Token": "sample",
    });
    assert.equal(result.status, "verified");
  }
  for (const [status, expected] of [
    [401, "denied"],
    [403, "denied"],
    [503, "unavailable"],
    [200, "mismatch"],
  ]) {
    const result = await profile(cfg, "sample", identity(cfg, email), () =>
      Response.json({ payload: { emailId: "other@example.org" } }, { status }),
    );
    assert.equal(result.status, expected);
  }
});

test("ciphertext cannot be moved between sellers or users", () => {
  const row = { userId: "u", workspaceId: "w", environment: "sandbox", identity: "a" };
  row.encrypted = encrypt(cfg, row, "sample");
  assert.equal(decrypt(cfg, row), "sample");
  for (const key of ["userId", "workspaceId", "environment", "identity", "marketplaceAccountId"]) {
    assert.throws(() => decrypt(cfg, { ...row, [key]: "other" }));
  }
});

function model() {
  const rows = [];
  const matches = (where) => (row) =>
    Object.entries(where).every(([k, v]) =>
      k === "marketplace"
        ? row.marketplace.marketplaceCode === v.marketplaceCode
        : v?.gt
          ? row[k] > v.gt
          : v?.lte
            ? row[k] <= v.lte
            : row[k] === v,
    );
  return {
    rows,
    create({ data }) {
      rows.push({ id: String(rows.length), ...data });
    },
    findFirst({ where, select }) {
      const row = rows.find(matches(where));
      return row && select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : row;
    },
    update(args) {
      return this.updateMany(args);
    },
    findMany({ where, select }) {
      return rows
        .filter(matches(where))
        .map((r) => Object.fromEntries(Object.keys(select).map((k) => [k, r[k]])));
    },
    deleteMany({ where }) {
      const list = rows.filter(matches(where));
      for (const r of list) rows.splice(rows.indexOf(r), 1);
      return { count: list.length };
    },
    updateMany({ where, data }) {
      const list = rows.filter(matches(where));
      list.forEach((r) => Object.assign(r, data));
      return { count: list.length };
    },
  };
}

test("callback ownership, replay, duplicate, expiry, verify and disconnect", async (t) => {
  const db = {
    marketplaceAccount: model(),
    snapdealConnection: model(),
    snapdealAttempt: model(),
    $transaction: (fn) => fn(db),
  };
  for (const id of ["0", "1", "other", "foreign"]) {
    db.marketplaceAccount.create({
      data: {
        id,
        userId: id === "foreign" ? "elsewhere" : "w",
        isActive: true,
        marketplace: { marketplaceCode: id === "other" ? "AMAZON" : "SNAPDEAL" },
        updatedAt: new Date(),
        connectionStatus: "NOT_CONNECTED",
      },
    });
  }
  const app = express();
  let user = "alice",
    session = "one",
    status = "verified";
  app.use(express.json());
  app.use(
    "/api/v1/marketplace-accounts/snapdeal",
    snapdealRouter(
      db,
      (req, res, next) => {
        Object.assign(req, {
          actualUserId: user,
          workspaceId: "w",
          sessionId: session,
          user: { role: "SUPERADMIN" },
        });
        next();
      },
      async () => ({ status, company: "Demo" }),
    ),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port + "/api/v1/marketplace-accounts/snapdeal";
  const send = (path, method = "GET", body) =>
    fetch(base + path, {
      method,
      redirect: "manual",
      headers: { authorization: "Bearer test", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const start = (seller = email, marketplaceAccountId = seller === email ? "0" : "1") =>
    send("/authorize", "POST", { marketplaceAccountId, environment: "sandbox", email: seller });
  const begin = async (seller) => {
    const url = new URL((await (await start(seller)).json()).url);
    assert.equal(url.hostname, "stg-authorize.snapdeal.com");
    assert.deepEqual([...url.searchParams.keys()], ["returnURL", "appId"]);
    return new URL(url.searchParams.get("returnURL")).pathname.split("snapdeal")[1];
  };
  const callback = async (path, query = "?authCode=sample") => {
    const r = await send(path + query);
    assert.equal(r.status, 303);
    assert.ok(!(await r.text()).includes("sample"));
    assert.equal(new URL(r.headers.get("location")).pathname, "/dashboard/profile");
    return new URL(r.headers.get("location")).searchParams.get("snapdeal");
  };
  assert.equal(
    (await send("/authorize", "POST", { environment: "sandbox", email, password: "rejected" })).status,
    400,
  );
  assert.equal((await start(email, "other")).status, 404);
  assert.equal((await start(email, "foreign")).status, 404);
  const setup = await send("/authorize", "POST", {
    marketplaceAccountId: "0",
    environment: "sandbox",
    email,
    fromSettings: true,
  });
  const settingsLogin = new URL((await setup.json()).url);
  const settingsPath = new URL(settingsLogin.searchParams.get("returnURL")).pathname.split("snapdeal")[1];
  assert.ok(settingsPath.endsWith("-settings"));
  assert.equal(await callback(settingsPath.replace("-settings", "")), "invalid");
  status = "denied";
  const redirected = await send(settingsPath + "?authCode=sample");
  assert.equal(redirected.status, 303);
  assert.equal(new URL(redirected.headers.get("location")).pathname, "/dashboard/settings/snapdeal");
  assert.equal(new URL(redirected.headers.get("location")).searchParams.get("snapdeal"), "denied");
  assert.ok(!redirected.headers.get("location").includes("sample"));
  status = "verified";
  const changed = await begin();
  db.marketplaceAccount.rows[0].updatedAt = new Date(Date.now() + 1000);
  assert.equal(await callback(changed), "invalid");
  const expired = await begin();
  db.snapdealAttempt.rows.at(-1).expiresAt = new Date(0);
  assert.equal(await callback(expired), "invalid");
  const path = await begin();
  assert.equal(await callback(path, "?authCode=a&authCode=b"), "invalid");
  user = "bob";
  assert.equal(await callback(path), "invalid");
  user = "alice";
  session = "two";
  assert.equal(await callback(path), "invalid");
  session = "one";
  assert.equal(await callback(path), "verified");
  assert.equal(await callback(path), "invalid");
  assert.equal((await start()).status, 409);
  assert.equal((await start(email, "1")).status, 409);
  const list = await (await send("/0")).json();
  assert.equal(list.connection.status, "verified");
  assert.ok(!("encrypted" in list.connection));
  assert.equal(db.marketplaceAccount.rows[0].connectionStatus, "CONNECTED");
  assert.equal(db.marketplaceAccount.rows[1].connectionStatus, "NOT_CONNECTED");
  assert.equal(await callback(await begin("second@example.org")), "verified");
  assert.equal(db.snapdealConnection.rows.length, 2);
  assert.equal((await send("/1", "DELETE")).status, 204);
  user = "bob";
  assert.equal((await send("/0")).status, 403);
  assert.equal((await send("/0", "DELETE")).status, 404);
  user = "alice";
  status = "denied";
  assert.equal((await send("/0/verify", "PATCH")).status, 204);
  assert.equal(db.snapdealConnection.rows[0].status, "denied");
  assert.equal(db.marketplaceAccount.rows[0].connectionStatus, "FAILED");
  assert.equal((await send("/0", "DELETE")).status, 204);
  assert.equal(db.marketplaceAccount.rows[0].connectionStatus, "NOT_CONNECTED");
  assert.equal(await callback(await begin()), "denied");
  assert.equal(db.snapdealConnection.rows.length, 0);
});
