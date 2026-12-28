import crypto from "crypto";
import http from "http";
import https from "https";
import { Router } from "express";
import prisma from "../config/prisma.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";

const router = Router();

const COOKIE_NAME = "msa_token";
const REFRESH_COOKIE_NAME = "msa_refresh_token";
const COOKIE_PATH = "/api/v1/marketing-saas";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const inFlightRefreshByUser = new Map();

function getTargetBaseUrl() {
  return (
    process.env.MARKETING_SAAS_API_URL ||
    "https://marketing-saas-backend-eight.vercel.app/api/v1"
  ).replace(/\/+$/, "");
}

function getCookieOptions(req) {
  const isHttps = Boolean(
    req?.secure ||
      String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase() === "https"
  );
  return {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    path: COOKIE_PATH,
  };
}

async function resolveOrderOsUserId(req) {
  try {
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : null;
    const token = headerToken || req.cookies?.accessToken || null;
    if (!token) return null;
    const decoded = verifyAccessToken(token);
    if (!decoded?.id) return null;

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        role: true,
        createdById: true,
        userMapping: {
          select: {
            superAdminId: true,
            admin: {
              select: {
                id: true,
                role: true,
                userMapping: { select: { superAdminId: true } },
              },
            },
          },
        },
      },
    });
    return resolveWorkspaceSuperAdminId(user) || decoded.id;
  } catch {
    return null;
  }
}

async function getConnectionForUser(userId) {
  if (!userId) return null;
  if (prisma.marketingSaasConnection) {
    return prisma.marketingSaasConnection.findUnique({ where: { userId } });
  }
  const rows = await prisma.$queryRaw`
    SELECT * FROM "Marketing_Saas_Connections" WHERE "userId" = ${userId} LIMIT 1
  `;
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function getRefreshTokenForUser(userId) {
  if (!userId) return null;
  try {
    const rows = await prisma.$queryRaw`
      SELECT "saasRefreshToken" FROM "Marketing_Saas_Connections" WHERE "userId" = ${userId} LIMIT 1
    `;
    return Array.isArray(rows) && rows[0]?.saasRefreshToken
      ? String(rows[0].saasRefreshToken)
      : null;
  } catch {
    return null;
  }
}

async function saveTokensForUser(userId, saasToken, saasRefreshToken = null) {
  if (!userId || !saasToken) return;
  const now = new Date();
  try {
    await prisma.$executeRaw`
      UPDATE "Marketing_Saas_Connections"
      SET "saasToken" = ${String(saasToken)},
          "saasRefreshToken" = COALESCE(${saasRefreshToken ? String(saasRefreshToken) : null}, "saasRefreshToken"),
          "updatedAt" = ${now}
      WHERE "userId" = ${userId}
    `;
  } catch {
    if (prisma.marketingSaasConnection) {
      await prisma.marketingSaasConnection
        .updateMany({
          where: { userId },
          data: { saasToken: String(saasToken), updatedAt: now },
        })
        .catch(() => {});
    }
  }
}

async function refreshMarketingSaasToken(orderOsUserId, refreshToken) {
  const cleanRefresh = String(refreshToken || "").trim();
  if (!cleanRefresh) return { token: null, refreshToken: null, permanentFailure: false };

  const dedupeKey = orderOsUserId || cleanRefresh;
  if (inFlightRefreshByUser.has(dedupeKey)) {
    return inFlightRefreshByUser.get(dedupeKey);
  }

  const run = (async () => {
    try {
      const targetUrl = `${getTargetBaseUrl()}/auth/refresh-token`;
      const bodyBuffer = Buffer.from(
        JSON.stringify({ refreshToken: cleanRefresh }),
        "utf8"
      );
      const refreshRes = await forwardToMarketingSaas(
        { method: "POST" },
        targetUrl,
        {
          accept: "application/json",
          "content-type": "application/json",
        },
        bodyBuffer
      );

      let parsed = null;
      try {
        parsed = JSON.parse(refreshRes.body.toString("utf8"));
      } catch {
        parsed = null;
      }

      if (refreshRes.status >= 200 && refreshRes.status < 300 && parsed?.data?.token) {
        const nextToken = String(parsed.data.token);
        const nextRefresh = parsed.data.refreshToken
          ? String(parsed.data.refreshToken)
          : cleanRefresh;
        if (orderOsUserId) {
          await saveTokensForUser(orderOsUserId, nextToken, nextRefresh);
        }
        return {
          token: nextToken,
          refreshToken: nextRefresh,
          permanentFailure: false,
        };
      }

      return {
        token: null,
        refreshToken: null,
        permanentFailure: refreshRes.status === 401 || refreshRes.status === 404,
      };
    } catch {
      return { token: null, refreshToken: null, permanentFailure: false };
    } finally {
      inFlightRefreshByUser.delete(dedupeKey);
    }
  })();

  inFlightRefreshByUser.set(dedupeKey, run);
  return run;
}

async function upsertConnectionForUser(
  userId,
  saasUser,
  saasToken,
  saasRefreshToken = null
) {
  if (!userId || !saasUser?.id || !saasToken) return;
  const now = new Date();
  if (prisma.marketingSaasConnection) {
    await prisma.marketingSaasConnection.upsert({
      where: { userId },
      update: {
        saasUserId: String(saasUser.id),
        saasEmail: String(saasUser.email || ""),
        saasName: String(saasUser.name || ""),
        saasRole: String(saasUser.role || "USER"),
        saasToken: String(saasToken),
        updatedAt: now,
      },
      create: {
        id: crypto.randomUUID(),
        userId,
        saasUserId: String(saasUser.id),
        saasEmail: String(saasUser.email || ""),
        saasName: String(saasUser.name || ""),
        saasRole: String(saasUser.role || "USER"),
        saasToken: String(saasToken),
      },
    });
    if (saasRefreshToken) {
      await saveTokensForUser(userId, saasToken, saasRefreshToken);
    }
    return;
  }

  const id = crypto.randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "Marketing_Saas_Connections" (
      "id", "userId", "saasUserId", "saasEmail", "saasName", "saasRole", "saasToken", "createdAt", "updatedAt"
    ) VALUES (
      ${id}, ${userId}, ${String(saasUser.id)}, ${String(saasUser.email || "")}, ${String(saasUser.name || "")}, ${String(saasUser.role || "USER")}, ${String(saasToken)}, ${now}, ${now}
    )
    ON CONFLICT ("userId") DO UPDATE SET
      "saasUserId" = EXCLUDED."saasUserId",
      "saasEmail" = EXCLUDED."saasEmail",
      "saasName" = EXCLUDED."saasName",
      "saasRole" = EXCLUDED."saasRole",
      "saasToken" = EXCLUDED."saasToken",
      "updatedAt" = EXCLUDED."updatedAt"
  `;
  if (saasRefreshToken) {
    await saveTokensForUser(userId, saasToken, saasRefreshToken);
  }
}

async function deleteConnectionForUser(userId) {
  if (!userId) return;
  if (prisma.marketingSaasConnection) {
    await prisma.marketingSaasConnection.deleteMany({ where: { userId } });
    return;
  }
  await prisma.$executeRaw`
    DELETE FROM "Marketing_Saas_Connections" WHERE "userId" = ${userId}
  `;
}

function forwardToMarketingSaas(req, targetUrl, headers, jsonBodyBuffer) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === "https:" ? https : http;

    const reqHeaders = { ...headers };
    if (jsonBodyBuffer) {
      reqHeaders["content-length"] = String(jsonBodyBuffer.length);
    }

    const proxyReq = client.request(
      parsed,
      {
        method: req.method,
        headers: reqHeaders,
      },
      (proxyRes) => {
        const chunks = [];
        proxyRes.on("data", (chunk) => chunks.push(chunk));
        proxyRes.on("end", () => {
          const ct = proxyRes.headers["content-type"];
          resolve({
            status: proxyRes.statusCode || 502,
            contentType: Array.isArray(ct) ? ct[0] : ct || "application/json",
            body: Buffer.concat(chunks),
          });
        });
      }
    );

    proxyReq.on("error", reject);

    if (jsonBodyBuffer) {
      proxyReq.write(jsonBodyBuffer);
      proxyReq.end();
    } else if (!["GET", "HEAD"].includes(req.method)) {
      req.pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  });
}

router.post("/auth/logout", async (req, res, next) => {
  try {
    const orderOsUserId = await resolveOrderOsUserId(req);
    if (orderOsUserId) {
      await deleteConnectionForUser(orderOsUserId);
    }
    res.clearCookie(COOKIE_NAME, getCookieOptions(req));
    res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.use(async (req, res) => {
  const subPath = req.url.replace(/^\/+/, "");
  const targetBase = getTargetBaseUrl();
  const targetUrl = `${targetBase}/${subPath}`;
  const orderOsUserId = await resolveOrderOsUserId(req);

  const headers = {};
  if (req.headers["content-type"]) {
    headers["content-type"] = req.headers["content-type"];
  }
  if (req.headers["content-length"]) {
    headers["content-length"] = req.headers["content-length"];
  }

  let msaToken = null;
  let msaRefreshToken = null;
  if (orderOsUserId) {
    try {
      const conn = await getConnectionForUser(orderOsUserId);
      msaToken = conn?.saasToken || null;
      msaRefreshToken =
        conn?.saasRefreshToken || (await getRefreshTokenForUser(orderOsUserId));
    } catch {
      msaToken = null;
      msaRefreshToken = null;
    }
  } else {
    msaToken = req.cookies?.[COOKIE_NAME] || null;
    msaRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] || null;
  }

  if (msaToken) {
    headers["authorization"] = `Bearer ${msaToken}`;
  }

  const isJson = req.is("application/json") && req.body !== undefined;
  const jsonBodyBuffer = isJson
    ? Buffer.from(JSON.stringify(req.body), "utf8")
    : undefined;

  let upstreamRes;
  try {
    upstreamRes = await forwardToMarketingSaas(
      req,
      targetUrl,
      headers,
      jsonBodyBuffer
    );
  } catch (err) {
    const detail = err?.code || err?.message || "Connection failed";
    return res.status(502).json({
      success: false,
      message: `Unable to reach Marketing SaaS API (${targetBase}): ${detail}`,
    });
  }

  // Exchange one-time code, save per-OrderOS-user binding in DB, and set HttpOnly cookie
  if (req.method === "POST" && req.path === "/auth/exchange-code") {
    let parsedJson = null;
    try {
      parsedJson = JSON.parse(upstreamRes.body.toString("utf8"));
    } catch {
      parsedJson = null;
    }

    if (
      upstreamRes.status < 200 ||
      upstreamRes.status >= 300 ||
      !parsedJson?.data?.token
    ) {
      return res
        .status(upstreamRes.status || 401)
        .json(parsedJson || { success: false, message: "Code exchange failed" });
    }

    if (orderOsUserId) {
      try {
        await upsertConnectionForUser(
          orderOsUserId,
          parsedJson.data.user,
          parsedJson.data.token,
          parsedJson.data.refreshToken || null
        );
      } catch (err) {
        console.error("Failed to save MarketingSaasConnection:", err);
      }
    }

    res.cookie(COOKIE_NAME, parsedJson.data.token, {
      ...getCookieOptions(req),
      maxAge: COOKIE_MAX_AGE_MS,
    });
    if (parsedJson.data.refreshToken) {
      res.cookie(REFRESH_COOKIE_NAME, parsedJson.data.refreshToken, {
        ...getCookieOptions(req),
        maxAge: REFRESH_COOKIE_MAX_AGE_MS,
      });
    }

    return res.status(200).json({
      success: true,
      message: parsedJson.message || "External login successful",
      data: { user: parsedJson.data.user },
    });
  }

  let refreshPermanentFailure = false;
  const canRetryBody =
    ["GET", "HEAD", "DELETE"].includes(req.method) || isJson;
  if (upstreamRes.status === 401 && msaRefreshToken && canRetryBody) {
    const refreshed = await refreshMarketingSaasToken(
      orderOsUserId,
      msaRefreshToken
    );
    if (refreshed.token) {
      headers["authorization"] = `Bearer ${refreshed.token}`;
      res.cookie(COOKIE_NAME, refreshed.token, {
        ...getCookieOptions(req),
        maxAge: COOKIE_MAX_AGE_MS,
      });
      if (refreshed.refreshToken) {
        res.cookie(REFRESH_COOKIE_NAME, refreshed.refreshToken, {
          ...getCookieOptions(req),
          maxAge: REFRESH_COOKIE_MAX_AGE_MS,
        });
      }
      try {
        upstreamRes = await forwardToMarketingSaas(
          req,
          targetUrl,
          headers,
          jsonBodyBuffer
        );
      } catch {
        // Keep original response if retry fails
      }
    } else {
      refreshPermanentFailure = refreshed.permanentFailure;
    }
  }

  if (
    req.path === "/auth/me" &&
    (upstreamRes.status === 401 || upstreamRes.status === 404) &&
    (!msaRefreshToken || refreshPermanentFailure || upstreamRes.status === 404)
  ) {
    if (orderOsUserId) {
      await deleteConnectionForUser(orderOsUserId).catch(() => {});
    }
    res.clearCookie(COOKIE_NAME, getCookieOptions(req));
    res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
  }

  res.setHeader("content-type", upstreamRes.contentType);
  return res.status(upstreamRes.status).send(upstreamRes.body);
});

export async function deleteMarketingSaasBatchOrders(userId, orderIds, fallbackPairs = []) {
  const hasOrderIds = Array.isArray(orderIds) && orderIds.length > 0;
  const hasFallbackPairs = Array.isArray(fallbackPairs) && fallbackPairs.length > 0;
  if (!userId || (!hasOrderIds && !hasFallbackPairs)) {
    return { skipped: true, deletedCount: 0 };
  }

  const connection = await getConnectionForUser(userId);
  if (!connection?.saasToken) {
    return { skipped: true, deletedCount: 0 };
  }

  const targetUrl = `${getTargetBaseUrl()}/orders/delete-batch-orders`;
  const jsonBodyBuffer = Buffer.from(
    JSON.stringify({ orderIds: orderIds || [], fallbackPairs: fallbackPairs || [] }),
    "utf8"
  );

  let activeToken = connection.saasToken;
  let upstreamRes = await forwardToMarketingSaas(
    { method: "POST" },
    targetUrl,
    {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${activeToken}`,
    },
    jsonBodyBuffer
  );

  if (upstreamRes.status === 401) {
    const msaRefreshToken =
      connection.saasRefreshToken || (await getRefreshTokenForUser(userId));
    if (msaRefreshToken) {
      const refreshed = await refreshMarketingSaasToken(userId, msaRefreshToken);
      if (refreshed.token) {
        activeToken = refreshed.token;
        upstreamRes = await forwardToMarketingSaas(
          { method: "POST" },
          targetUrl,
          {
            accept: "application/json",
            "content-type": "application/json",
            authorization: `Bearer ${activeToken}`,
          },
          jsonBodyBuffer
        );
      }
    }
  }

  let parsed = null;
  try {
    parsed = JSON.parse(upstreamRes.body.toString("utf8"));
  } catch {
    parsed = null;
  }

  if (upstreamRes.status < 200 || upstreamRes.status >= 300) {
    throw new Error(
      parsed?.message || `Marketing SaaS delete-batch-orders failed (${upstreamRes.status})`
    );
  }

  return {
    skipped: false,
    deletedCount: Number(parsed?.data?.deletedCount || 0),
  };
}

export default router;
