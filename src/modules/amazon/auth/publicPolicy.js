import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { decryptToken, getEncryptionKey } from "../common/crypto.js";

export const indiaHosts = { SELLER: "sellercentral.amazon.in", VENDOR: "www.vendorcentral.in" };

export function apiCallbackUri(env = process.env) {
  const uri = env.AMAZON_OAUTH_REDIRECT_URI;
  if (!URL.canParse(uri)) return null;
  const url = new URL(uri);
  return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname === "/api/v1/amazon/auth/callback" ? uri : null;
}

// Only the original settings tab has the verifier needed by /connect/complete.
export function forwardAmazonConsent(req, res) {
  const config = publicConfig("VENDOR") || publicConfig("SELLER");
  if (!config || !apiCallbackUri()) return res.sendStatus(404);
  const target = new URL(config.redirect);
  if (target.pathname === "/api/v1/amazon/auth/callback") return res.sendStatus(503);
  const query = req.query;
  if (query.error || !query.spapi_oauth_code && !query.amazon_callback_uri) {
    target.searchParams.set("error", "authorization_failed");
  } else {
    const fields = query.spapi_oauth_code
      ? ["spapi_oauth_code", "state", "selling_partner_id"]
      : ["amazon_callback_uri", "amazon_state", "selling_partner_id"];
    for (const field of fields) {
      if (typeof query[field] !== "string" || !query[field]) return res.sendStatus(400);
      target.searchParams.set(field, query[field]);
    }
    if (query.spapi_oauth_code) target.searchParams.set("via_api", "1");
  }
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  return res.redirect(target.href);
}

export function publicConfig(kind, env = process.env) {
  if (!Object.hasOwn(indiaHosts, kind)) return null;
  const prefix = "AMAZON_PUBLIC_" + kind + "_";
  const appId = env[prefix + "APP_ID"];
  const clientId = env[prefix + "CLIENT_ID"];
  const clientSecret = env[prefix + "CLIENT_SECRET"];
  const redirect = env.AMAZON_PUBLIC_REDIRECT_URI;
  if (!appId || !clientId || !clientSecret || !redirect) return null;
  try {
    const url = new URL(redirect);
    if (url.protocol !== "https:" || url.search || url.hash || url.username || url.password) return null;
    getEncryptionKey();
  } catch { return null; }
  return { kind, appId, clientId, clientSecret, redirect, beta: env[prefix + "BETA"] === "true" };
}

// The browser retains the verifier in the same tab. Amazon only receives the signed state.
function sign(config, userId, verifier, value) {
  return createHmac("sha256", getEncryptionKey()).update(JSON.stringify([
    "amazon-public", config.kind, config.appId, config.redirect, userId, verifier, value,
  ])).digest("hex");
}

export function startConsent(config, userId) {
  const verifier = randomBytes(32).toString("hex");
  const value = Date.now() + 900000 + "." + randomBytes(16).toString("hex");
  const state = value + "." + sign(config, userId, verifier, value);
  const url = new URL("https://" + indiaHosts[config.kind] + "/apps/authorize/consent");
  url.search = new URLSearchParams({ application_id: config.appId, state });
  if (config.beta) url.searchParams.set("version", "beta");
  return { url: url.href, verifier, state };
}

export function checkConsent(config, userId, { state, verifier }) {
  if (typeof state !== "string" || !/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(state) ||
      typeof verifier !== "string" || !/^[a-f0-9]{64}$/.test(verifier)) return false;
  const [exp, nonce, signature] = state.split(".");
  return Number(exp) > Date.now() && timingSafeEqual(Buffer.from(signature),
    Buffer.from(sign(config, userId, verifier, exp + "." + nonce)));
}

export function readPublicToken(config, account, connection) {
  const grant = JSON.parse(decryptToken(connection.encryptedRefreshToken));
  if (!config || grant.kind !== config.kind || grant.appId !== config.appId ||
      grant.userId !== account.userId || grant.accountId !== account.id ||
      grant.partnerId !== account.sellerCode || !grant.token) throw Error("Invalid Amazon authorization");
  return grant.token;
}
