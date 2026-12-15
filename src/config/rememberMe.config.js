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

const isLocalOrIpHost = (hostname) => {
  if (!hostname) return true;
  const clean = String(hostname).toLowerCase().split(":")[0];
  if (clean === "localhost" || clean === "127.0.0.1" || clean === "::1") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true;
  return false;
};

const getRequestHostname = (req) => {
  if (!req) return "";
  const forwardedHost = String(req.headers?.["x-forwarded-host"] || "")
    .split(",")[0]
    .trim();
  const rawHost = forwardedHost || req.hostname || req.headers?.host || "";
  return String(rawHost).split(":")[0].trim().toLowerCase();
};

export const isHttpsRequest = (req) => {
  if (!req) return process.env.NODE_ENV === "production";
  const forwardedProto = String(req.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (req.secure || forwardedProto === "https") {
    return true;
  }
  const hostname = getRequestHostname(req);
  if (isLocalOrIpHost(hostname)) {
    return false;
  }
  return Boolean(
    process.env.NODE_ENV === "production" ||
      String(process.env.BACKEND_URL || "").startsWith("https://")
  );
};

export const getEffectiveCookieDomain = (req) => {
  const hostname = getRequestHostname(req);
  if (!hostname || isLocalOrIpHost(hostname)) {
    return undefined;
  }

  if (REMEMBER_ME_CONFIG.COOKIE_DOMAIN) {
    const configured = REMEMBER_ME_CONFIG.COOKIE_DOMAIN.toLowerCase();
    const bare = configured.startsWith(".") ? configured.slice(1) : configured;
    if (hostname === bare || hostname.endsWith(`.${bare}`)) {
      return configured;
    }
    return undefined;
  }

  // Auto-share cookie across frontend/backend subdomains (e.g., netuorderos.io & api.netuorderos.io)
  try {
    const frontendUrl = process.env.FRONTEND_URL;
    if (frontendUrl) {
      const frontendHost = new URL(frontendUrl).hostname.toLowerCase();
      if (!isLocalOrIpHost(frontendHost)) {
        const rootCandidate = frontendHost.replace(/^www\./, "");
        if (
          hostname === rootCandidate ||
          hostname.endsWith(`.${rootCandidate}`)
        ) {
          return `.${rootCandidate}`;
        }
      }
    }
  } catch {}

  return undefined;
};

// Use __Host- prefix when HTTPS-only and no Domain attribute is set (host-locked cookie)
export const getRememberMeCookieName = (req) => {
  return isHttpsRequest(req) && !getEffectiveCookieDomain(req)
    ? "__Host-remember_me"
    : "remember_me";
};

export const getCsrfCookieName = (req) => {
  return isHttpsRequest(req) && !getEffectiveCookieDomain(req)
    ? "__Host-csrf"
    : "csrf_token";
};

export const getRememberMeCookieOptions = (req, maxAgeMs = REMEMBER_ME_ABSOLUTE_MS) => {
  const secure = isHttpsRequest(req);
  const domain = getEffectiveCookieDomain(req);
  const sameSite = process.env.COOKIE_SAMESITE || "lax";
  const opts = {
    httpOnly: true, // Prevent XSS JavaScript access to persistent token cookie
    secure,
    sameSite,
    path: "/",
    maxAge: maxAgeMs,
  };
  if (domain) {
    opts.domain = domain;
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
  const domain = getEffectiveCookieDomain(req);
  const sameSite = process.env.COOKIE_SAMESITE || "lax";
  const opts = {
    httpOnly: false, // Readable by same-origin client for double-submit header
    secure,
    sameSite,
    path: "/",
    maxAge: REMEMBER_ME_ABSOLUTE_MS,
  };
  if (domain) {
    opts.domain = domain;
  }
  return opts;
};

export const readRememberMeCookieFromReq = (req) => {
  if (!req?.cookies) return null;
  // When a shared domain is active, prefer domain-scoped remember_me over legacy host-only __Host-remember_me
  if (getEffectiveCookieDomain(req)) {
    return (
      req.cookies["remember_me"] ||
      req.cookies["__Host-remember_me"] ||
      null
    );
  }
  return (
    req.cookies["__Host-remember_me"] ||
    req.cookies["remember_me"] ||
    null
  );
};

export const readCsrfCookieFromReq = (req) => {
  if (!req?.cookies) return null;
  // When a shared domain is active, prefer domain-scoped csrf_token over legacy host-only __Host-csrf
  if (getEffectiveCookieDomain(req)) {
    return req.cookies["csrf_token"] || req.cookies["__Host-csrf"] || null;
  }
  return req.cookies["__Host-csrf"] || req.cookies["csrf_token"] || null;
};

export const AUTH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const setAuthCookies = (req, res, { accessToken, refreshToken } = {}) => {
  if (!res || typeof res.cookie !== "function") return;
  const opts = getRememberMeCookieOptions(req, AUTH_TOKEN_MAX_AGE_MS);
  // Clear any legacy host-only cookies so they cannot shadow domain-scoped cookies
  const hostOnlyClearOpts = opts.domain
    ? (() => {
        const { domain: _ignored, maxAge: _maxAge, ...rest } = opts;
        return { ...rest, expires: new Date(0) };
      })()
    : null;

  if (accessToken) {
    if (hostOnlyClearOpts && typeof res.clearCookie === "function") {
      res.clearCookie("accessToken", hostOnlyClearOpts);
    }
    res.cookie("accessToken", accessToken, opts);
  }
  if (refreshToken) {
    if (hostOnlyClearOpts && typeof res.clearCookie === "function") {
      res.clearCookie("refreshToken", hostOnlyClearOpts);
    }
    res.cookie("refreshToken", refreshToken, opts);
  }
};

export const clearAuthCookies = (req, res) => {
  if (!res || typeof res.clearCookie !== "function") return;
  const clearOpts = getClearRememberMeCookieOptions(req);
  res.clearCookie("accessToken", clearOpts);
  res.clearCookie("refreshToken", clearOpts);
  if (clearOpts.domain) {
    const { domain: _ignored, ...hostOnlyClearOpts } = clearOpts;
    res.clearCookie("accessToken", hostOnlyClearOpts);
    res.clearCookie("refreshToken", hostOnlyClearOpts);
  }
  const isHttps = Boolean(
    req?.secure ||
      String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase() === "https"
  );
  res.clearCookie("msa_token", {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    path: "/api/v1/marketing-saas",
  });
};
