import prisma from "../config/prisma.js";

export const createUserSession = async ({
  userId,
  authMethod = "PASSWORD",
  stepUpVerifiedAt = null,
  userAgentHash = null,
  ipTruncated = null,
  expiresAt,
}) => {
  return prisma.userSession.create({
    data: {
      userId,
      authMethod,
      stepUpVerifiedAt,
      userAgentHash,
      ipTruncated,
      expiresAt,
    },
  });
};

export const findActiveUserSession = async (sessionId) => {
  if (!sessionId) return null;
  return prisma.userSession.findFirst({
    where: {
      id: sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  });
};

export const touchUserSession = async (sessionId) => {
  if (!sessionId) return null;
  return prisma.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { lastActiveAt: new Date() },
  });
};

export const markSessionStepUp = async (sessionId, userId) => {
  return prisma.userSession.updateMany({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
    },
    data: {
      stepUpVerifiedAt: new Date(),
      lastActiveAt: new Date(),
    },
  });
};

export const revokeUserSession = async (sessionId) => {
  if (!sessionId) return null;
  return prisma.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

export const revokeAllSessionsForUser = async (userId, exceptSessionId = null) => {
  const where = {
    userId,
    revokedAt: null,
  };
  if (exceptSessionId) {
    where.id = { not: exceptSessionId };
  }
  return prisma.userSession.updateMany({
    where,
    data: { revokedAt: new Date() },
  });
};

export const createRememberMeToken = async (data) => {
  return prisma.rememberMeToken.create({ data });
};

export const findRememberMeBySelector = async (selector) => {
  if (!selector) return null;
  return prisma.rememberMeToken.findUnique({
    where: { selector },
    include: {
      user: {
        include: {
          userMapping: {
            select: {
              superAdminId: true,
              adminId: true,
              allowedPages: true,
              departments: true,
              companies: true,
              superAdmin: {
                select: { id: true, fullName: true, email: true, role: true },
              },
              admin: {
                select: { id: true, fullName: true, email: true, role: true },
              },
            },
          },
        },
      },
    },
  });
};

export const findRememberMeByPreviousSelector = async (previousSelector) => {
  if (!previousSelector) return null;
  return prisma.rememberMeToken.findFirst({
    where: { previousSelector },
    orderBy: { rotatedAt: "desc" },
    include: {
      user: {
        include: {
          userMapping: {
            select: {
              superAdminId: true,
              adminId: true,
              allowedPages: true,
              departments: true,
              companies: true,
              superAdmin: {
                select: { id: true, fullName: true, email: true, role: true },
              },
              admin: {
                select: { id: true, fullName: true, email: true, role: true },
              },
            },
          },
        },
      },
    },
  });
};

/**
 * Atomic compare-and-swap rotation so concurrent requests cannot rotate the same token twice.
 */
export const atomicRotateRememberMeToken = async ({
  id,
  expectedValidatorHash,
  newSelector,
  newValidatorHash,
  previousSelector,
  previousValidatorHash,
  idleExpiresAt,
  userAgent,
  userAgentHash,
  ipTruncated,
  deviceLabel,
}) => {
  const now = new Date();
  return prisma.rememberMeToken.updateMany({
    where: {
      id,
      validatorHash: expectedValidatorHash,
      revokedAt: null,
    },
    data: {
      selector: newSelector,
      validatorHash: newValidatorHash,
      previousSelector,
      previousValidatorHash,
      rotatedAt: now,
      lastUsedAt: now,
      idleExpiresAt,
      userAgent,
      userAgentHash,
      ipTruncated,
      deviceLabel,
    },
  });
};

export const revokeRememberMeFamily = async (familyId, reason = "THEFT_DETECTED") => {
  if (!familyId) return null;
  return prisma.rememberMeToken.updateMany({
    where: { familyId, revokedAt: null },
    data: {
      revokedAt: new Date(),
      revokeReason: reason,
    },
  });
};

export const revokeRememberMeBySelector = async (selector, reason = "LOGOUT") => {
  if (!selector) return null;
  return prisma.rememberMeToken.updateMany({
    where: {
      OR: [{ selector }, { previousSelector: selector }],
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
      revokeReason: reason,
    },
  });
};

export const revokeAllRememberMeForUser = async (userId, reason = "REVOKED_ALL") => {
  if (!userId) return null;
  return prisma.rememberMeToken.updateMany({
    where: { userId, revokedAt: null },
    data: {
      revokedAt: new Date(),
      revokeReason: reason,
    },
  });
};

export const incrementUserTokenVersion = async (userId) => {
  return prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
  });
};

export const listActiveRememberMeForUser = async (userId) => {
  const now = new Date();
  return prisma.rememberMeToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      idleExpiresAt: { gt: now },
    },
    orderBy: { lastUsedAt: "desc" },
    select: {
      id: true,
      selector: true,
      familyId: true,
      deviceLabel: true,
      ipTruncated: true,
      createdAt: true,
      lastUsedAt: true,
      expiresAt: true,
      idleExpiresAt: true,
    },
  });
};

export const revokeRememberMeByIdForUser = async (id, userId, reason = "USER_REVOKED") => {
  return prisma.rememberMeToken.updateMany({
    where: { id, userId, revokedAt: null },
    data: {
      revokedAt: new Date(),
      revokeReason: reason,
    },
  });
};

/**
 * Enforces per-user persistent device cap by revoking oldest active tokens above maxDevices - 1.
 */
export const evictOldestRememberMeIfOverLimit = async (userId, maxDevices) => {
  const now = new Date();
  const active = await prisma.rememberMeToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      idleExpiresAt: { gt: now },
    },
    orderBy: { lastUsedAt: "asc" },
    select: { id: true },
  });

  if (active.length < maxDevices) return 0;

  const toEvictCount = active.length - maxDevices + 1;
  const idsToEvict = active.slice(0, toEvictCount).map((t) => t.id);
  const res = await prisma.rememberMeToken.updateMany({
    where: { id: { in: idsToEvict } },
    data: {
      revokedAt: now,
      revokeReason: "DEVICE_LIMIT_EVICTED",
    },
  });
  return res.count;
};

export const deleteExpiredAndRevokedAuthRecords = async (retentionDays = 7) => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

  const [tokensResult, sessionsResult] = await Promise.all([
    prisma.rememberMeToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: cutoff } },
          { idleExpiresAt: { lt: cutoff } },
          { revokedAt: { lt: cutoff } },
        ],
      },
    }),
    prisma.userSession.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: cutoff } },
          { revokedAt: { lt: cutoff } },
        ],
      },
    }),
  ]);

  return {
    deletedTokens: tokensResult.count,
    deletedSessions: sessionsResult.count,
  };
};
