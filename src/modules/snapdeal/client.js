import { createCipheriv, createDecipheriv, createHmac, randomBytes, hkdfSync } from "node:crypto";

export const environments = ["sandbox", "production"];

export function config(environment, env = process.env) {
  if (!environments.includes(environment)) return null;
  const prefix = "SNAPDEAL_" + environment.toUpperCase() + "_";
  const appId = env[prefix + "APP_ID"];
  const clientId = env[prefix + "CLIENT_ID"];
  const partnerToken = env[prefix + "X_AUTH_TOKEN"];
  const secret = env.SNAPDEAL_ENCRYPTION_KEY;
  const origin = env.SNAPDEAL_BACKEND_ORIGIN;
  if (!appId || !clientId || !partnerToken || !/^[a-f0-9]{64}$/i.test(secret || "")) return null;
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin || "")) return null;
  const staging = environment === "sandbox";
  return {
    origin, appId, clientId, partnerToken,
    key: hkdfSync("sha256", Buffer.from(secret, "hex"), environment, "snapdeal-aes", 32),
    digestKey: hkdfSync("sha256", Buffer.from(secret, "hex"), environment, "snapdeal-hmac", 32),
    login: staging ? "https://stg-authorize.snapdeal.com" : "https://authorize.snapdeal.com",
    gateway: staging ? "https://staging-apigateway.snapdeal.com" : "https://apigateway.snapdeal.com",
  };
}

export function authorizationUrl(cfg, state) {
  const url = new URL("/authserverui/login", cfg.login);
  url.searchParams.set("returnURL", cfg.origin + "/api/v1/marketplace-accounts/snapdeal/callback/" + state);
  url.searchParams.set("appId", cfg.appId);
  return url.href;
}

export function digest(cfg, ...parts) {
  return createHmac("sha256", cfg.digestKey).update(JSON.stringify(parts)).digest("hex");
}

export function identity(cfg, email) {
  return digest(cfg, "seller", email.trim().toLowerCase());
}

function binding(row) {
  return Buffer.from(JSON.stringify([row.workspaceId, row.userId, row.marketplaceAccountId, row.environment, row.identity]));
}

export function encrypt(cfg, row, token) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cfg.key, nonce);
  cipher.setAAD(binding(row));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}

export function decrypt(cfg, row) {
  const data = Buffer.from(row.encrypted, "base64");
  const cipher = createDecipheriv("aes-256-gcm", cfg.key, data.subarray(0, 12));
  cipher.setAAD(binding(row));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}

export async function profile(cfg, token, expected, request = fetch) {
  try {
    const response = await request(cfg.gateway + "/seller-api/seller/profile", {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { clientId: cfg.clientId, "X-Auth-Token": cfg.partnerToken, "X-Seller-AuthZ-Token": token },
    });
    if (response.status === 401 || response.status === 403) return { status: "denied" };
    if (response.status !== 200) return { status: "unavailable" };
    const { payload } = await response.json();
    if (typeof payload?.emailId !== "string" || !payload.emailId.trim()) return { status: "unavailable" };
    if (identity(cfg, payload.emailId) !== expected) return { status: "mismatch" };
    const company = typeof payload.companyName === "string" ? payload.companyName.trim() : "";
    return { status: "verified", company: company && !company.includes(token) && !company.includes(cfg.partnerToken) ? company : "Snapdeal seller" };
  } catch {
    return { status: "unavailable" };
  }
}
