/**
 * Secure Logger for Amazon SP-API Integration
 * Automatically redacts sensitive credentials, tokens, and authorization codes.
 */

const SENSITIVE_KEYS = [
  "refresh_token",
  "access_token",
  "client_secret",
  "spapi_oauth_code",
  "code",
  "authorization",
  "x-amz-access-token",
  "credentials",
  "token", "secret", "state", "headers", "config",
];

export function redactSensitive(obj) {
  if (!obj || typeof obj !== "object") return obj;

  if (Array.isArray(obj)) {
    return obj.map(redactSensitive);
  }

  const copy = {};
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_KEYS.some((sk) => lowerKey.includes(sk))) {
      copy[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      copy[key] = redactSensitive(value);
    } else {
      copy[key] = value;
    }
  }
  return copy;
}

export const amazonLogger = {
  info: (message, meta = {}) => {
    console.log(`[Amazon SP-API] ℹ️ ${message}`, meta ? JSON.stringify(redactSensitive(meta)) : "");
  },
  warn: (message, meta = {}) => {
    console.warn(`[Amazon SP-API] ⚠️ ${message}`, meta ? JSON.stringify(redactSensitive(meta)) : "");
  },
  error: (message, error = {}) => {
    const errorDetails = error instanceof Error
      ? { status: error.status }
      : error;
    console.error(`[Amazon SP-API] ❌ ${message}`, JSON.stringify(redactSensitive(errorDetails)));
  },
};
