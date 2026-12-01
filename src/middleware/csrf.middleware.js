import {
  getCsrfCookieName,
  getCsrfCookieOptions,
  getEffectiveCookieDomain,
  readCsrfCookieFromReq,
} from "../config/rememberMe.config.js";
import {
  constantTimeStringEquals,
  generateCsrfToken,
} from "../utils/security.js";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://netuorderos.io",
  "https://www.netuorderos.io",
];

export const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) {
    return true;
  }
  return (
    DEFAULT_ALLOWED_ORIGINS.includes(origin) ||
    origin.endsWith(".netuorderos.io") ||
    /^http:\/\/localhost:\d+$/.test(origin) ||
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
    /^http:\/\/192\.168\.\d+\.\d+:\d+$/.test(origin)
  );
};

export const issueCsrfTokenController = (req, res) => {
  const cookieOpts = getCsrfCookieOptions(req);
  const hasDomain = Boolean(getEffectiveCookieDomain(req));
  if (hasDomain && typeof res.clearCookie === "function") {
    const { domain: _ignored, maxAge: _maxAge, ...hostOnlyOpts } = cookieOpts;
    res.clearCookie("__Host-csrf", { ...hostOnlyOpts, expires: new Date(0) });
  }

  let token = hasDomain ? req.cookies?.["csrf_token"] || null : readCsrfCookieFromReq(req);
  if (!token) {
    token = generateCsrfToken();
    res.cookie(getCsrfCookieName(req), token, cookieOpts);
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    success: true,
    data: { csrfToken: token },
  });
};

/**
 * Enforces Origin/Referer allowlist + double-submit CSRF token validation
 * on state-changing cookie-authenticated endpoints.
 */
export const verifyCsrfAndOrigin = (req, res, next) => {
  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({
      success: false,
      message: "Cross-origin request rejected",
    });
  }

  if (!origin && referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isAllowedOrigin(refOrigin)) {
        return res.status(403).json({
          success: false,
          message: "Cross-origin referer rejected",
        });
      }
    } catch {
      return res.status(403).json({
        success: false,
        message: "Invalid referer header",
      });
    }
  }

  // Allow Bearer-authenticated API/mobile clients without browser CSRF cookie when no remember-me cookie is relied upon
  const hasBearer =
    typeof req.headers.authorization === "string" &&
    req.headers.authorization.startsWith("Bearer ");
  const cookieCsrf = readCsrfCookieFromReq(req);
  const headerCsrf =
    typeof req.headers["x-csrf-token"] === "string"
      ? req.headers["x-csrf-token"]
      : "";

  if (cookieCsrf) {
    if (!headerCsrf || !constantTimeStringEquals(headerCsrf, cookieCsrf)) {
      return res.status(403).json({
        success: false,
        message: "Invalid or missing CSRF token",
      });
    }
    return next();
  }

  if (hasBearer) {
    return next();
  }

  // If browser sends a cookie-based state-changing request without CSRF cookie & header, reject unless explicit test/origin bypass is absent -> fail closed
  return res.status(403).json({
    success: false,
    message: "CSRF token cookie is required",
  });
};
