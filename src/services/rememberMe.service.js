import crypto from "crypto";
import pino from "pino";
import prisma from "../config/prisma.js";
import {
  REMEMBER_ME_ABSOLUTE_MS,
  REMEMBER_ME_CONFIG,
  REMEMBER_ME_GRACE_MS,
  REMEMBER_ME_IDLE_MS,
  USER_SESSION_MS,
  getClearRememberMeCookieOptions,
  getRememberMeCookieName,
  getRememberMeCookieOptions,
} from "../config/rememberMe.config.js";
import {
  atomicRotateRememberMeToken,
  createRememberMeToken,
  createUserSession,
  evictOldestRememberMeIfOverLimit,
  findRememberMeByPreviousSelector,
  findRememberMeBySelector,
  incrementUserTokenVersion,
  listActiveRememberMeForUser,
  revokeAllRememberMeForUser,
  revokeAllSessionsForUser,
  revokeRememberMeByIdForUser,
  revokeRememberMeBySelector,
  revokeRememberMeFamily,
} from "../repositories/rememberMe.repository.js";
import {
  createRefreshToken,
  deleteRefreshTokensByUserId,
} from "../repositories/auth.repository.js";
import {
  generateAccessToken,
  generateRefreshToken,
} from "../utils/jwt.js";
import {
  constantTimeHashEquals,
  generateSplitToken,
  getClientIp,
  hashTokenSecret,
  hashUserAgent,
  parseDeviceLabel,
  parseRememberMeCookie,
  sanitizeUserAgent,
  truncateIp,
} from "../utils/security.js";
import { sendMail } from "../mailer/mailer.js";

const securityLogger = pino({
  name: "auth-security",
  level: process.env.LOG_LEVEL || "info",
});

export const formatAuthUserResponse = (user) => ({
  id: user.id,
  fullName: user.fullName,
  username: user.username,
  email: user.email,
  phone: user.phone || null,
  avatar: user.avatar || null,
  dob: user.dob || null,
  gender: user.gender || null,
  departments: user.departments || user.userMapping?.departments || [],
  companies: user.companies || user.userMapping?.companies || [],
  role: user.role,
  rights: user.rights || null,
  allowedPages:
    user.allowedPages && user.allowedPages.length > 0
      ? user.allowedPages
      : user.userMapping?.allowedPages || [],
  userMapping: user.userMapping
    ? {
        ...user.userMapping,
        allowedPages:
          user.allowedPages && user.allowedPages.length > 0
            ? user.allowedPages
            : user.userMapping?.allowedPages || [],
        superAdmin:
          user.userMapping.superAdmin ||
          (user.userMapping.admin?.role === "SUPERADMIN"
            ? user.userMapping.admin
            : null),
        admin:
          user.role === "ADMIN" && user.userMapping.admin?.role === "SUPERADMIN"
            ? null
            : user.userMapping.admin,
      }
    : null,
});

export const clearRememberMeCookie = (req, res) => {
  const clearOpts = getClearRememberMeCookieOptions(req);
  res.clearCookie("remember_me", clearOpts);
  if (clearOpts.domain) {
    const { domain: _ignored, ...hostOnlyClearOpts } = clearOpts;
    res.clearCookie("__Host-remember_me", hostOnlyClearOpts);
    res.clearCookie("remember_me", hostOnlyClearOpts);
  } else {
    res.clearCookie("__Host-remember_me", clearOpts);
  }
};

export const setRememberMeCookie = (req, res, selector, validator, maxAgeMs) => {
  res.setHeader("Cache-Control", "no-store, private");
  const opts = getRememberMeCookieOptions(req, maxAgeMs);
  if (opts.domain && typeof res.clearCookie === "function") {
    const { domain: _ignored, maxAge: _maxAge, ...hostOnlyOpts } = opts;
    const hostOnlyClearOpts = { ...hostOnlyOpts, expires: new Date(0) };
    res.clearCookie("__Host-remember_me", hostOnlyClearOpts);
    res.clearCookie("remember_me", hostOnlyClearOpts);
  }
  res.cookie(
    getRememberMeCookieName(req),
    `${selector}:${validator}`,
    opts
  );
};

const notifySecurityTheft = async (user, context) => {
  try {
    await prisma.notification.create({
      data: {
        userId: user.id,
        title: "Suspicious Login Activity Detected",
        message:
          "A persistent login token was reused out of sequence and all linked sessions were revoked for your protection.",
        type: "SECURITY_ALERT",
      },
    });
  } catch (err) {
    securityLogger.warn({ userId: user.id, err: err?.message }, "Failed to create security notification");
  }

  if (user.email) {
    sendMail({
      to: user.email,
      subject: "Security Alert: Suspicious Persistent Session Revoked",
      html: `<p>Hello ${user.fullName || "User"},</p>
        <p>We detected potential reuse of an expired or rotated <strong>Remember Me</strong> session token on your Chkudi OrderOS account (${context.ipTruncated || "unknown IP"}).</p>
        <p>For your safety, all sessions in that login family were immediately signed out. If this was not you, please sign in and change your password immediately.</p>`,
    }).catch((err) => {
      securityLogger.warn({ userId: user.id, err: err?.message }, "Failed to send theft alert email");
    });
  }
};

export const issueSessionForUser = async ({
  user,
  authMethod = "PASSWORD",
  req,
  stepUpVerifiedAt = null,
}) => {
  const ua = sanitizeUserAgent(req?.headers?.["user-agent"] || "");
  const uaHash = hashUserAgent(ua);
  const ipTruncated = truncateIp(getClientIp(req));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + USER_SESSION_MS);

  const session = await createUserSession({
    userId: user.id,
    authMethod,
    stepUpVerifiedAt: stepUpVerifiedAt ?? (authMethod === "PASSWORD" ? now : null),
    userAgentHash: uaHash,
    ipTruncated,
    expiresAt,
  });

  const jwtPayload = {
    id: user.id,
    email: user.email,
    role: user.role,
    sid: session.id,
    authMethod,
    tokenVersion: user.tokenVersion ?? 1,
  };

  // Remember-me restores issue shorter-lived access tokens (1h) while standard logins keep 7d
  const accessToken = generateAccessToken(
    jwtPayload,
    authMethod === "REMEMBER_ME" ? { expiresIn: "1h" } : undefined
  );
  const refreshToken = generateRefreshToken({
    id: user.id,
    email: user.email,
    role: user.role,
    sid: session.id,
    tokenVersion: user.tokenVersion ?? 1,
  });

  const refreshExpiresAt = new Date();
  refreshExpiresAt.setDate(refreshExpiresAt.getDate() + 7);
  await createRefreshToken({
    token: refreshToken,
    userId: user.id,
    expiresAt: refreshExpiresAt,
  });

  return { session, accessToken, refreshToken };
};

export const issueRememberMeTokenAndCookie = async ({ user, req, res }) => {
  await evictOldestRememberMeIfOverLimit(user.id, REMEMBER_ME_CONFIG.MAX_DEVICES);

  const { selector, validator } = generateSplitToken();
  const validatorHash = hashTokenSecret(validator);
  const familyId = crypto.randomUUID();
  const ua = sanitizeUserAgent(req?.headers?.["user-agent"] || "");
  const uaHash = hashUserAgent(ua);
  const ipTruncated = truncateIp(getClientIp(req));
  const deviceLabel = parseDeviceLabel(ua);
  const now = Date.now();
  const expiresAt = new Date(now + REMEMBER_ME_ABSOLUTE_MS);
  const idleExpiresAt = new Date(now + REMEMBER_ME_IDLE_MS);

  await createRememberMeToken({
    userId: user.id,
    selector,
    validatorHash,
    familyId,
    tokenVersion: user.tokenVersion ?? 1,
    deviceLabel,
    userAgent: ua || null,
    userAgentHash: uaHash,
    ipTruncated,
    idleExpiresAt,
    expiresAt,
  });

  setRememberMeCookie(req, res, selector, validator, REMEMBER_ME_ABSOLUTE_MS);

  securityLogger.info(
    { event: "REMEMBER_ME_ISSUED", userId: user.id, familyId, deviceLabel },
    "Issued remember-me persistent token"
  );
};

const handleTheftDetected = async ({ token, req, res, reason }) => {
  await revokeRememberMeFamily(token.familyId, reason);
  await revokeAllSessionsForUser(token.userId);
  clearRememberMeCookie(req, res);

  const ipTruncated = truncateIp(getClientIp(req));
  securityLogger.error(
    {
      event: "REMEMBER_ME_THEFT_DETECTED",
      userId: token.userId,
      familyId: token.familyId,
      reason,
      ipTruncated,
    },
    "Token theft or replay detected; revoked token family"
  );

  if (token.user) {
    await notifySecurityTheft(token.user, { ipTruncated });
  }
};

const isTokenRecordActiveAndUserAllowed = (token, now) => {
  if (!token || !token.user) return false;
  if (token.revokedAt) return false;
  if (token.expiresAt <= now || token.idleExpiresAt <= now) return false;
  if (!token.user.isActive || token.user.isLocked) return false;
  if ((token.user.tokenVersion ?? 1) !== (token.tokenVersion ?? 1)) return false;
  return true;
};

export const hasValidRememberMeForUser = async ({ rawCookie, userId }) => {
  if (!rawCookie || !userId) return false;

  const parsed = parseRememberMeCookie(rawCookie);
  if (!parsed) return false;

  const { selector, validator } = parsed;
  const token = await findRememberMeBySelector(selector);
  if (!token || token.userId !== userId) return false;

  const now = new Date();
  if (!isTokenRecordActiveAndUserAllowed(token, now)) return false;

  return constantTimeHashEquals(validator, token.validatorHash);
};

export const rememberLoginService = async ({ rawCookie, req, res }) => {
  res.setHeader("Cache-Control", "no-store, private");

  const parsed = parseRememberMeCookie(rawCookie);
  if (!parsed) {
    clearRememberMeCookie(req, res);
    return { authenticated: false };
  }

  const { selector, validator } = parsed;
  const now = new Date();
  const ua = sanitizeUserAgent(req?.headers?.["user-agent"] || "");
  const uaHash = hashUserAgent(ua);
  const ipTruncated = truncateIp(getClientIp(req));
  const deviceLabel = parseDeviceLabel(ua);

  const token = await findRememberMeBySelector(selector);

  if (token) {
    if (!isTokenRecordActiveAndUserAllowed(token, now)) {
      clearRememberMeCookie(req, res);
      return { authenticated: false };
    }

    const validatorMatches = constantTimeHashEquals(validator, token.validatorHash);
    if (!validatorMatches) {
      await handleTheftDetected({
        token,
        req,
        res,
        reason: "VALIDATOR_MISMATCH",
      });
      return { authenticated: false };
    }

    // Rotate token atomically (CAS) to protect against parallel requests
    const { selector: newSelector, validator: newValidator } = generateSplitToken();
    const newValidatorHash = hashTokenSecret(newValidator);
    const nextIdleMs = Math.min(
      REMEMBER_ME_IDLE_MS,
      Math.max(0, token.expiresAt.getTime() - now.getTime())
    );
    const nextIdleExpiresAt = new Date(now.getTime() + nextIdleMs);

    const casResult = await atomicRotateRememberMeToken({
      id: token.id,
      expectedValidatorHash: token.validatorHash,
      newSelector,
      newValidatorHash,
      previousSelector: token.selector,
      previousValidatorHash: token.validatorHash,
      idleExpiresAt: nextIdleExpiresAt,
      userAgent: ua || null,
      userAgentHash: uaHash,
      ipTruncated,
      deviceLabel,
    });

    if (casResult.count === 0) {
      // Another parallel tab rotated this token milliseconds earlier; verify grace window cleanly
      const reloaded = await findRememberMeByPreviousSelector(selector);
      const withinGrace =
        reloaded &&
        isTokenRecordActiveAndUserAllowed(reloaded, now) &&
        reloaded.rotatedAt &&
        now.getTime() - reloaded.rotatedAt.getTime() <= REMEMBER_ME_GRACE_MS &&
        constantTimeHashEquals(validator, reloaded.previousValidatorHash);

      if (!withinGrace) {
        clearRememberMeCookie(req, res);
        return { authenticated: false };
      }

      const { session, accessToken, refreshToken } = await issueSessionForUser({
        user: reloaded.user,
        authMethod: "REMEMBER_ME",
        req,
      });
      securityLogger.info(
        { event: "REMEMBER_ME_GRACE_HIT", userId: reloaded.userId, sessionId: session.id },
        "Parallel tab authenticated inside rotation grace window"
      );
      return {
        authenticated: true,
        requiresStepUp: Boolean(
          reloaded.userAgentHash && uaHash && reloaded.userAgentHash !== uaHash
        ),
        data: {
          user: formatAuthUserResponse(reloaded.user),
          accessToken,
          refreshToken,
          authMethod: "REMEMBER_ME",
        },
      };
    }

    const uaDrift = Boolean(token.userAgentHash && uaHash && token.userAgentHash !== uaHash);
    if (uaDrift) {
      securityLogger.warn(
        { event: "REMEMBER_ME_UA_DRIFT", userId: token.userId, familyId: token.familyId },
        "User-Agent changed during remember-me rotation; step-up flagged"
      );
    }

    const { session, accessToken, refreshToken } = await issueSessionForUser({
      user: token.user,
      authMethod: "REMEMBER_ME",
      req,
    });

    const cookieMaxAgeMs = Math.max(1000, token.expiresAt.getTime() - now.getTime());
    setRememberMeCookie(req, res, newSelector, newValidator, cookieMaxAgeMs);

    securityLogger.info(
      {
        event: "REMEMBER_ME_ROTATED",
        userId: token.userId,
        familyId: token.familyId,
        sessionId: session.id,
      },
      "Rotated remember-me token and issued new session"
    );

    return {
      authenticated: true,
      requiresStepUp: uaDrift,
      data: {
        user: formatAuthUserResponse(token.user),
        accessToken,
        refreshToken,
        authMethod: "REMEMBER_ME",
      },
    };
  }

  // Selector not found as current -> check previousSelector (parallel-tab or dropped response grace window)
  const prevToken = await findRememberMeByPreviousSelector(selector);
  if (prevToken) {
    if (!isTokenRecordActiveAndUserAllowed(prevToken, now)) {
      clearRememberMeCookie(req, res);
      return { authenticated: false };
    }

    const matchesPrevious = constantTimeHashEquals(
      validator,
      prevToken.previousValidatorHash
    );
    const withinGrace =
      prevToken.rotatedAt &&
      now.getTime() - prevToken.rotatedAt.getTime() <= REMEMBER_ME_GRACE_MS;

    if (matchesPrevious && withinGrace) {
      const { session, accessToken, refreshToken } = await issueSessionForUser({
        user: prevToken.user,
        authMethod: "REMEMBER_ME",
        req,
      });
      securityLogger.info(
        { event: "REMEMBER_ME_GRACE_HIT", userId: prevToken.userId, sessionId: session.id },
        "Allowed delayed/parallel request inside grace window"
      );
      return {
        authenticated: true,
        requiresStepUp: Boolean(
          prevToken.userAgentHash && uaHash && prevToken.userAgentHash !== uaHash
        ),
        data: {
          user: formatAuthUserResponse(prevToken.user),
          accessToken,
          refreshToken,
          authMethod: "REMEMBER_ME",
        },
      };
    }

    // Outside grace window or wrong validator for previousSelector -> stolen token reuse!
    await handleTheftDetected({
      token: prevToken,
      req,
      res,
      reason: matchesPrevious ? "REUSED_ROTATED_TOKEN" : "PREV_VALIDATOR_MISMATCH",
    });
    return { authenticated: false };
  }

  clearRememberMeCookie(req, res);
  return { authenticated: false };
};

export const revokeCurrentRememberMeForLogout = async ({ rawCookie, req, res }) => {
  const parsed = parseRememberMeCookie(rawCookie);
  if (parsed?.selector) {
    await revokeRememberMeBySelector(parsed.selector, "LOGOUT");
    securityLogger.info({ event: "REMEMBER_ME_LOGOUT_REVOKED" }, "Revoked remember-me token on logout");
  }
  clearRememberMeCookie(req, res);
};

export const revokeAllAuthForUserService = async (
  userId,
  reason = "SECURITY_REVOKE_ALL"
) => {
  await Promise.all([
    revokeAllRememberMeForUser(userId, reason),
    revokeAllSessionsForUser(userId),
    deleteRefreshTokensByUserId(userId),
    incrementUserTokenVersion(userId),
  ]);
  securityLogger.info(
    { event: "REMEMBER_ME_REVOKE_ALL", userId, reason },
    "Revoked all sessions and remember-me tokens for user"
  );
};

export const listUserDevicesService = async (userId, rawCookie = null) => {
  const parsed = parseRememberMeCookie(rawCookie);
  const currentSelector = parsed?.selector || null;
  const rows = await listActiveRememberMeForUser(userId);
  return rows.map((row) => ({
    id: row.id,
    deviceLabel: row.deviceLabel || "Browser Session",
    ipTruncated: row.ipTruncated || "Hidden",
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    idleExpiresAt: row.idleExpiresAt,
    isCurrentDevice: Boolean(currentSelector && row.selector === currentSelector),
  }));
};

export const revokeUserDeviceService = async ({
  userId,
  tokenId,
  rawCookie,
  req,
  res,
}) => {
  const parsed = parseRememberMeCookie(rawCookie);
  const active = await listActiveRememberMeForUser(userId);
  const target = active.find((t) => t.id === tokenId);

  const result = await revokeRememberMeByIdForUser(tokenId, userId, "USER_REVOKED");
  if (target && parsed?.selector && target.selector === parsed.selector && req && res) {
    clearRememberMeCookie(req, res);
  }
  securityLogger.info(
    { event: "REMEMBER_ME_DEVICE_REVOKED", userId, tokenId },
    "User revoked persistent device session"
  );
  return result.count > 0;
};
