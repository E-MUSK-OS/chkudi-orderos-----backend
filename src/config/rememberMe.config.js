const parsePositiveInt = (raw, fallback) => {
  const num = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

export const REMEMBER_ME_CONFIG = {
  // Configurable absolute & idle lifetimes (15 days by default)
  ABSOLUTE_DAYS: parsePositiveInt(process.env.REMEMBER_ME_ABSOLUTE_DAYS, 15),
  IDLE_DAYS: parsePositiveInt(process.env.REMEMBER_ME_IDLE_DAYS, 15),
  // Grace window (15s) prevents parallel browser tabs or dropped responses from triggering false theft alerts
  GRACE_SECONDS: parsePositiveInt(process.env.REMEMBER_ME_GRACE_SECONDS, 15),
  // Per-user device cap; oldest active persistent login is evicted when exceeded
  MAX_DEVICES: parsePositiveInt(process.env.REMEMBER_ME_MAX_DEVICES, 10),
  // Global invalidation version; bumping invalidates all issued remember-me tokens
  COOKIE_SECRET_VERSION: parsePositiveInt(process.env.REMEMBER_ME_COOKIE_SECRET_VERSION, 1),
  // Server-side session lifetime & step-up freshness window
  USER_SESSION_DAYS: parsePositiveInt(process.env.USER_SESSION_DAYS, 15),
  STEP_UP_FRESH_MINUTES: parsePositiveInt(process.env.STEP_UP_FRESH_MINUTES, 15),
  // Cleanup retention for revoked/expired rows before hard purge
  CLEANUP_RETENTION_DAYS: parsePositiveInt(process.env.REMEMBER_ME_CLEANUP_RETENTION_DAYS, 7),
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN ? process.env.COOKIE_DOMAIN.trim() : undefined,
};

export const REMEMBER_ME_ABSOLUTE_MS =
  REMEMBER_ME_CONFIG.ABSOLUTE_DAYS * 24 * 60 * 60 * 1000;
export const REMEMBER_ME_IDLE_MS =
  REMEMBER_ME_CONFIG.IDLE_DAYS * 24 * 60 * 60 * 1000;
export const REMEMBER_ME_GRACE_MS = REMEMBER_ME_CONFIG.GRACE_SECONDS * 1000;
export const USER_SESSION_MS =
  REMEMBER_ME_CONFIG.USER_SESSION_DAYS * 24 * 60 * 60 * 1000;
export const STEP_UP_FRESH_MS =
  REMEMBER_ME_CONFIG.STEP_UP_FRESH_MINUTES * 60 * 1000;

export const isHttpsRequest = (req) => {
  if (!req) return process.env.NODE_ENV === "production";
  const forwardedProto = String(req.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return Boolean(
    req.secure ||
      forwardedProto === "https" ||
      process.env.NODE_ENV === "production"
  );
};

// Use __Host- prefix when HTTPS-only and no Domain attribute is set (host-locked cookie)
export const getRememberMeCookieName = (req) => {
  return isHttpsRequest(req) && !REMEMBER_ME_CONFIG.COOKIE_DOMAIN
    ? "__Host-remember_me"
    : "remember_me";
};

export const getCsrfCookieName = (req) => {
  return isHttpsRequest(req) && !REMEMBER_ME_CONFIG.COOKIE_DOMAIN
    ? "__Host-csrf"
    : "csrf_token";
};

export const getRememberMeCookieOptions = (req, maxAgeMs = REMEMBER_ME_ABSOLUTE_MS) => {
  const secure = isHttpsRequest(req);
  const sameSite = process.env.COOKIE_SAMESITE || (secure && REMEMBER_ME_CONFIG.COOKIE_DOMAIN ? "none" : "lax");
  const opts = {
    httpOnly: true, // Prevent XSS JavaScript access to persistent token cookie
    secure,
    sameSite,
    path: "/",
    maxAge: maxAgeMs,
  };
  if (REMEMBER_ME_CONFIG.COOKIE_DOMAIN) {
    opts.domain = REMEMBER_ME_CONFIG.COOKIE_DOMAIN;
  }
  return opts;
};

export const getClearRememberMeCookieOptions = (req) => {
  const { maxAge, ...base } = getRememberMeCookieOptions(req, 0);
  return {
    ...base,
    expires: new Date(0),
  };
};

export const getCsrfCookieOptions = (req) => {
  const secure = isHttpsRequest(req);
  const sameSite = process.env.COOKIE_SAMESITE || (secure && REMEMBER_ME_CONFIG.COOKIE_DOMAIN ? "none" : "lax");
  const opts = {
    httpOnly: false, // Readable by same-origin client for double-submit header
    secure,
    sameSite,
    path: "/",
    maxAge: REMEMBER_ME_ABSOLUTE_MS,
  };
  if (REMEMBER_ME_CONFIG.COOKIE_DOMAIN) {
    opts.domain = REMEMBER_ME_CONFIG.COOKIE_DOMAIN;
  }
  return opts;
};

export const readRememberMeCookieFromReq = (req) => {
  if (!req?.cookies) return null;
  return (
    req.cookies["__Host-remember_me"] ||
    req.cookies["remember_me"] ||
    null
  );
};

export const readCsrfCookieFromReq = (req) => {
  if (!req?.cookies) return null;
  return req.cookies["__Host-csrf"] || req.cookies["csrf_token"] || null;
};
