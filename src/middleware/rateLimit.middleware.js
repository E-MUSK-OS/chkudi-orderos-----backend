import rateLimit from "express-rate-limit";
import { readRememberMeCookieFromReq } from "../config/rememberMe.config.js";
import { getClientIp, parseRememberMeCookie } from "../utils/security.js";

const buildHandler = (message) => (_req, res) => {
  return res.status(429).json({
    success: false,
    message,
  });
};

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const ip = getClientIp(req) || "unknown";
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase()
      .slice(0, 120);
    return `login:${ip}:${email}`;
  },
  handler: buildHandler("Too many login attempts. Please try again in 15 minutes."),
});

export const rememberMeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const ip = getClientIp(req) || "unknown";
    const parsed = parseRememberMeCookie(readRememberMeCookieFromReq(req));
    const selectorKey = parsed?.selector || "none";
    return `remember:${ip}:${selectorKey}`;
  },
  handler: buildHandler("Too many session restore attempts. Please sign in again."),
});
