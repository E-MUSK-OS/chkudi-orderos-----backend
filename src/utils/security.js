import crypto from "crypto";

// Validated 60-char bcrypt hash for constant-time timing parity when email does not exist
export const DUMMY_BCRYPT_HASH =
  "$2b$10$sMjGRjDD5Q0wY/BBBc8hEORlq.uBSVcNwBAYcIlNe2KE6u/RieRfu";

const COOKIE_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,32}:[A-Za-z0-9_-]{40,64}$/;

/**
 * Generates a split token using Node CSPRNG (crypto.randomBytes).
 * selector: 16 bytes (22 base64url chars) public indexed lookup ID
 * validator: 32 bytes (43 base64url chars) secret never stored raw server-side
 */
export const generateSplitToken = () => {
  const selector = crypto.randomBytes(16).toString("base64url");
  const validator = crypto.randomBytes(32).toString("base64url");
  return { selector, validator };
};

/**
 * Generates a CSPRNG token suitable for CSRF double-submit cookies.
 */
export const generateCsrfToken = () => {
  return crypto.randomBytes(32).toString("base64url");
};

/**
 * Validates and splits a remember-me cookie of form `selector:validator`.
 * Returns null on any malformed input without throwing.
 */
export const parseRememberMeCookie = (rawCookie) => {
  if (typeof rawCookie !== "string") return null;
  const trimmed = rawCookie.trim();
  if (!trimmed || trimmed.length > 128 || !COOKIE_TOKEN_REGEX.test(trimmed)) {
    return null;
  }
  const idx = trimmed.indexOf(":");
  if (idx <= 0) return null;
  const selector = trimmed.slice(0, idx);
  const validator = trimmed.slice(idx + 1);
  if (!selector || !validator) return null;
  return { selector, validator };
};

/**
 * Computes SHA-256 hex digest for high-entropy secrets (validators, UA, etc.).
 */
export const hashTokenSecret = (secret) => {
  return crypto.createHash("sha256").update(String(secret)).digest("hex");
};

/**
 * Constant-time comparison between a raw presented validator and a stored SHA-256 hex hash.
 */
export const constantTimeHashEquals = (presentedSecret, storedHexHash) => {
  if (
    typeof presentedSecret !== "string" ||
    typeof storedHexHash !== "string" ||
    !presentedSecret ||
    !storedHexHash
  ) {
    return false;
  }
  try {
    const presentedDigest = crypto
      .createHash("sha256")
      .update(presentedSecret)
      .digest();
    const storedDigest = Buffer.from(storedHexHash, "hex");
    if (presentedDigest.length !== storedDigest.length) {
      return false;
    }
    return crypto.timingSafeEqual(presentedDigest, storedDigest);
  } catch {
    return false;
  }
};

/**
 * Constant-time comparison for two equal-purpose strings (e.g. CSRF tokens).
 */
export const constantTimeStringEquals = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Extracts and truncates client IP for privacy/GDPR (zeroes last IPv4 octet or IPv6 interface ID).
 */
export const getClientIp = (req) => {
  const raw =
    (typeof req?.ip === "string" && req.ip) ||
    (typeof req?.headers?.["x-forwarded-for"] === "string" &&
      req.headers["x-forwarded-for"].split(",")[0].trim()) ||
    req?.socket?.remoteAddress ||
    "";
  return raw.replace(/^::ffff:/i, "").trim().slice(0, 45);
};

export const truncateIp = (ip) => {
  const clean = String(ip || "")
    .replace(/^::ffff:/i, "")
    .trim();
  if (!clean) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split(".");
    parts[3] = "0";
    return parts.join(".").slice(0, 45);
  }
  if (clean.includes(":")) {
    const parts = clean.split(":").slice(0, 4);
    return `${parts.join(":")}::`.slice(0, 45);
  }
  return clean.slice(0, 45);
};

/**
 * Sanitizes and length-limits User-Agent header (max 255 chars), also producing a safe device label.
 */
export const sanitizeUserAgent = (ua) => {
  if (typeof ua !== "string") return "";
  return ua.replace(/[\x00-\x1F\x7F]/g, " ").trim().slice(0, 255);
};

export const hashUserAgent = (ua) => {
  const clean = sanitizeUserAgent(ua);
  if (!clean) return null;
  return hashTokenSecret(clean);
};

export const parseDeviceLabel = (ua) => {
  const clean = sanitizeUserAgent(ua);
  if (!clean) return "Unknown Browser";

  let browser = "Browser";
  if (/Edg\//i.test(clean)) browser = "Edge";
  else if (/OPR\//i.test(clean) || /Opera/i.test(clean)) browser = "Opera";
  else if (/Chrome\//i.test(clean)) browser = "Chrome";
  else if (/Firefox\//i.test(clean)) browser = "Firefox";
  else if (/Safari\//i.test(clean)) browser = "Safari";

  let os = "Device";
  if (/Windows NT/i.test(clean)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(clean)) os = "iOS";
  else if (/Android/i.test(clean)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(clean)) os = "macOS";
  else if (/Linux/i.test(clean)) os = "Linux";

  return `${browser} on ${os}`.slice(0, 120);
};
