import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { decryptToken, getEncryptionKey } from "../common/crypto.js";

export const indiaHosts = { SELLER: "sellercentral.amazon.in", VENDOR: "www.vendorcentral.in" };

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
