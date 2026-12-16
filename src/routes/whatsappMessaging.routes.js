import crypto from "crypto";
import http from "http";
import https from "https";
import { Router } from "express";
import prisma from "../config/prisma.js";
import { verifyAccessToken } from "../utils/jwt.js";

const router = Router();

const COOKIE_NAME = "wa_token";
const COOKIE_PATH = "/api/v1/whatsapp-messaging";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function getTargetBaseUrl() {
  return (
    process.env.WHATSAPP_CLONE_API_URL ||
    "https://api.netutechno.tech/api/v1"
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

function resolveOrderOsUserId(req) {
  try {
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : null;
    const token = headerToken || req.cookies?.accessToken || null;
    if (!token) return null;
    const decoded = verifyAccessToken(token);
    return decoded?.id || null;
  } catch {
    return null;
  }
}

async function getConnectionForUser(userId) {
  if (!userId) return null;
  if (prisma.whatsAppConnection) {
    return prisma.whatsAppConnection.findUnique({ where: { userId } });
  }
  const rows = await prisma.$queryRaw`
    SELECT * FROM "WhatsApp_Connections" WHERE "userId" = ${userId} LIMIT 1
  `;
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function upsertConnectionForUser(userId, waUser, waToken) {
  if (!userId || !waUser?.id || !waToken) return;
  const now = new Date();
  const waEmail = waUser.email ? String(waUser.email) : null;
  const waPhone = waUser.phone ? String(waUser.phone) : null;
  const waUsername = waUser.username ? String(waUser.username) : null;
  const waFullName = String(waUser.fullName || waUser.username || waUser.email || "WhatsApp User");
  const waBusinessName = waUser.businessName ? String(waUser.businessName) : null;
  const waRole = String(waUser.role || "USER");

  if (prisma.whatsAppConnection) {
    await prisma.whatsAppConnection.upsert({
      where: { userId },
      update: {
        waUserId: String(waUser.id),
        waEmail,
        waPhone,
        waUsername,
        waFullName,
        waBusinessName,
        waRole,
        waToken: String(waToken),
        updatedAt: now,
      },
      create: {
        id: crypto.randomUUID(),
        userId,
        waUserId: String(waUser.id),
        waEmail,
        waPhone,
        waUsername,
        waFullName,
        waBusinessName,
        waRole,
        waToken: String(waToken),
      },
    });
    return;
  }

  const id = crypto.randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "WhatsApp_Connections" (
      "id", "userId", "waUserId", "waEmail", "waPhone", "waUsername", "waFullName", "waBusinessName", "waRole", "waToken", "createdAt", "updatedAt"
    ) VALUES (
      ${id}, ${userId}, ${String(waUser.id)}, ${waEmail}, ${waPhone}, ${waUsername}, ${waFullName}, ${waBusinessName}, ${waRole}, ${String(waToken)}, ${now}, ${now}
    )
    ON CONFLICT ("userId") DO UPDATE SET
      "waUserId" = EXCLUDED."waUserId",
      "waEmail" = EXCLUDED."waEmail",
      "waPhone" = EXCLUDED."waPhone",
      "waUsername" = EXCLUDED."waUsername",
      "waFullName" = EXCLUDED."waFullName",
      "waBusinessName" = EXCLUDED."waBusinessName",
      "waRole" = EXCLUDED."waRole",
      "waToken" = EXCLUDED."waToken",
      "updatedAt" = EXCLUDED."updatedAt"
  `;
}

async function deleteConnectionForUser(userId) {
  if (!userId) return;
  if (prisma.whatsAppConnection) {
    await prisma.whatsAppConnection.deleteMany({ where: { userId } });
    return;
  }
  await prisma.$executeRaw`
    DELETE FROM "WhatsApp_Connections" WHERE "userId" = ${userId}
  `;
}

function forwardToWhatsApp(req, targetUrl, headers, bodyBuffer) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(targetUrl);
    const transport = urlObj.protocol === "https:" ? https : http;

    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method: req.method,
      headers: {
        ...headers,
        host: urlObj.host,
      },
    };

    const proxyReq = transport.request(options, (proxyRes) => {
      const chunks = [];
      proxyRes.on("data", (chunk) => chunks.push(chunk));
      proxyRes.on("end", () => {
        resolve({
          status: proxyRes.statusCode || 500,
          contentType: proxyRes.headers["content-type"] || "application/json",
          body: Buffer.concat(chunks),
        });
      });
    });

    proxyReq.on("error", reject);

    if (bodyBuffer !== undefined) {
      proxyReq.setHeader("content-length", bodyBuffer.length);
      proxyReq.write(bodyBuffer);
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
    const orderOsUserId = resolveOrderOsUserId(req);
    if (orderOsUserId) {
      await deleteConnectionForUser(orderOsUserId);
    }
    res.clearCookie(COOKIE_NAME, getCookieOptions(req));
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.use(async (req, res) => {
  const subPath = req.url.replace(/^\/+/, "");
  const targetBase = getTargetBaseUrl();
  const targetUrl = `${targetBase}/${subPath}`;
  const orderOsUserId = resolveOrderOsUserId(req);

  const headers = {};
  if (req.headers["content-type"]) {
    headers["content-type"] = req.headers["content-type"];
  }
  if (req.headers["content-length"]) {
    headers["content-length"] = req.headers["content-length"];
  }

  let waToken = null;
  if (orderOsUserId) {
    try {
      const conn = await getConnectionForUser(orderOsUserId);
      waToken = conn?.waToken || null;
    } catch {
      waToken = null;
    }
  } else {
    waToken = req.cookies?.[COOKIE_NAME] || null;
  }

  // If checking /auth/me with no stored token, return 401 immediately without hitting upstream
  if (req.method === "GET" && req.path === "/auth/me" && !waToken) {
    return res.status(401).json({ success: false, message: "Not connected" });
  }

  if (waToken) {
    headers["authorization"] = `Bearer ${waToken}`;
  }

  const isJson = req.is("application/json") && req.body !== undefined;
  const jsonBodyBuffer = isJson
    ? Buffer.from(JSON.stringify(req.body), "utf8")
    : undefined;

  let upstreamRes;
  try {
    upstreamRes = await forwardToWhatsApp(
      req,
      targetUrl,
      headers,
      jsonBodyBuffer
    );
  } catch (err) {
    const detail = err?.code || err?.message || "Connection failed";
    return res.status(502).json({
      success: false,
      message: `Unable to reach WhatsApp Messaging API (${targetBase}): ${detail}`,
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

    const token = parsedJson?.data?.token || parsedJson?.token;
    const user = parsedJson?.data?.user || parsedJson?.user;

    if (
      upstreamRes.status < 200 ||
      upstreamRes.status >= 300 ||
      !token ||
      !user
    ) {
      return res
        .status(upstreamRes.status || 401)
        .json(parsedJson || { success: false, message: "Code exchange failed" });
    }

    if (orderOsUserId) {
      try {
        await upsertConnectionForUser(orderOsUserId, user, token);
      } catch (err) {
        console.error("Failed to save WhatsAppConnection:", err);
      }
    }

    res.cookie(COOKIE_NAME, token, {
      ...getCookieOptions(req),
      maxAge: COOKIE_MAX_AGE_MS,
    });

    return res.status(200).json({
      success: true,
      message: parsedJson.message || "External login successful",
      data: { user },
    });
  }

  // Normalize /auth/me response to { success: true, data: user }
  if (req.method === "GET" && req.path === "/auth/me") {
    if (upstreamRes.status === 401 || upstreamRes.status === 404) {
      if (orderOsUserId) {
        await deleteConnectionForUser(orderOsUserId).catch(() => {});
      }
      res.clearCookie(COOKIE_NAME, getCookieOptions(req));
    } else if (upstreamRes.status >= 200 && upstreamRes.status < 300) {
      let parsedJson = null;
      try {
        parsedJson = JSON.parse(upstreamRes.body.toString("utf8"));
      } catch {
        parsedJson = null;
      }
      const user = parsedJson?.data || parsedJson?.user;
      if (user) {
        return res.status(200).json({ success: true, data: user });
      }
    }
  }

  res.setHeader("content-type", upstreamRes.contentType);
  return res.status(upstreamRes.status).send(upstreamRes.body);
});

export default router;
