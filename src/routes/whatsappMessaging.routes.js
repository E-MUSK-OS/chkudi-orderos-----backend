import crypto from "crypto";
import http from "http";
import https from "https";
import { Router } from "express";
import * as XLSX from "xlsx";
import prisma from "../config/prisma.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import { getIO } from "../socket/socket.js";

const router = Router();

const COOKIE_NAME = "wa_token";
const REFRESH_COOKIE_NAME = "wa_refresh_token";
const COOKIE_PATH = "/api/v1/whatsapp-messaging";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const inFlightWaRefreshByUser = new Map();

const httpKeepAliveAgent = new http.Agent({ keepAlive: true });
const httpsKeepAliveAgent = new https.Agent({ keepAlive: true });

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
  if (prisma.whatsAppConnection) {
    return prisma.whatsAppConnection.findUnique({ where: { userId } });
  }
  const rows = await prisma.$queryRaw`
    SELECT * FROM "WhatsApp_Connections" WHERE "userId" = ${userId} LIMIT 1
  `;
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function getRefreshTokenForUser(userId) {
  if (!userId) return null;
  try {
    const rows = await prisma.$queryRaw`
      SELECT "waRefreshToken" FROM "WhatsApp_Connections" WHERE "userId" = ${userId} LIMIT 1
    `;
    return Array.isArray(rows) && rows[0]?.waRefreshToken
      ? String(rows[0].waRefreshToken)
      : null;
  } catch {
    return null;
  }
}

async function saveTokensForUser(userId, waToken, waRefreshToken = null) {
  if (!userId || !waToken) return;
  const now = new Date();
  try {
    await prisma.$executeRaw`
      UPDATE "WhatsApp_Connections"
      SET "waToken" = ${String(waToken)},
          "waRefreshToken" = COALESCE(${waRefreshToken ? String(waRefreshToken) : null}, "waRefreshToken"),
          "updatedAt" = ${now}
      WHERE "userId" = ${userId}
    `;
  } catch {
    if (prisma.whatsAppConnection) {
      await prisma.whatsAppConnection
        .updateMany({
          where: { userId },
          data: { waToken: String(waToken), updatedAt: now },
        })
        .catch(() => {});
    }
  }
}

async function refreshWhatsAppToken(orderOsUserId, refreshToken) {
  const cleanRefresh = String(refreshToken || "").trim();
  if (!cleanRefresh) return { token: null, refreshToken: null, permanentFailure: false };

  const dedupeKey = orderOsUserId || cleanRefresh;
  if (inFlightWaRefreshByUser.has(dedupeKey)) {
    return inFlightWaRefreshByUser.get(dedupeKey);
  }

  const run = (async () => {
    try {
      const targetUrl = `${getTargetBaseUrl()}/auth/refresh-token`;
      const bodyBuffer = Buffer.from(
        JSON.stringify({ refreshToken: cleanRefresh }),
        "utf8"
      );
      const refreshRes = await requestWhatsAppApi(
        "POST",
        targetUrl,
        {
          accept: "application/json",
          "content-type": "application/json",
        },
        bodyBuffer
      );

      const nextToken =
        refreshRes.data?.data?.token || refreshRes.data?.token || null;
      const nextRefresh =
        refreshRes.data?.data?.refreshToken ||
        refreshRes.data?.refreshToken ||
        cleanRefresh;

      if (refreshRes.ok && nextToken) {
        if (orderOsUserId) {
          await saveTokensForUser(orderOsUserId, String(nextToken), String(nextRefresh));
        }
        return {
          token: String(nextToken),
          refreshToken: String(nextRefresh),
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
      inFlightWaRefreshByUser.delete(dedupeKey);
    }
  })();

  inFlightWaRefreshByUser.set(dedupeKey, run);
  return run;
}

async function upsertConnectionForUser(
  userId,
  waUser,
  waToken,
  waRefreshToken = null
) {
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
    if (waRefreshToken) {
      await saveTokensForUser(userId, waToken, waRefreshToken);
    }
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
  if (waRefreshToken) {
    await saveTokensForUser(userId, waToken, waRefreshToken);
  }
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
    const isHttps = urlObj.protocol === "https:";
    const transport = isHttps ? https : http;

    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method: req.method,
      agent: isHttps ? httpsKeepAliveAgent : httpKeepAliveAgent,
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

function requestWhatsAppApi(method, targetUrl, headers, bodyBuffer) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(targetUrl);
    const isHttps = urlObj.protocol === "https:";
    const transport = isHttps ? https : http;

    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method,
      agent: isHttps ? httpsKeepAliveAgent : httpKeepAliveAgent,
      headers: {
        ...headers,
        host: urlObj.host,
        ...(bodyBuffer !== undefined
          ? { "content-length": String(bodyBuffer.length) }
          : {}),
      },
    };

    const apiReq = transport.request(options, (apiRes) => {
      const chunks = [];
      apiRes.on("data", (chunk) => chunks.push(chunk));
      apiRes.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let parsed = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = null;
        }
        resolve({
          status: apiRes.statusCode || 500,
          ok: (apiRes.statusCode || 500) >= 200 && (apiRes.statusCode || 500) < 300,
          data: parsed,
          raw,
        });
      });
    });

    apiReq.on("error", reject);
    if (bodyBuffer !== undefined) {
      apiReq.write(bodyBuffer);
    }
    apiReq.end();
  });
}

function buildMultipartFormBody(fields, file) {
  const boundary = `----OrderOSBoundary${crypto.randomBytes(12).toString("hex")}`;
  const parts = [];

  for (const [key, value] of Object.entries(fields || {})) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${String(
          value ?? ""
        )}\r\n`,
        "utf8"
      )
    );
  }

  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        "utf8"
      )
    );
    parts.push(file.buffer);
    parts.push(Buffer.from("\r\n", "utf8"));
  }

  parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts),
  };
}

function emitWhatsAppCampaignEvent(userId, eventName, payload) {
  if (!userId) return;
  try {
    getIO().to(`user:${userId}`).emit(eventName, payload);
  } catch {
    // Ignore if Socket.IO is not initialized
  }
}

async function processThankyouCampaignInBackground({
  jobId,
  orderOsUserId,
  waToken,
  targetBase,
  sheetName,
  batchLabel,
  contacts,
}) {
  try {
    const sheetPayload = Buffer.from(
      JSON.stringify({
        name: sheetName,
        description: `Thankyou Message (${batchLabel})`,
      }),
      "utf8"
    );

    let activeToken = waToken;
    let createSheetRes = await requestWhatsAppApi(
      "POST",
      `${targetBase}/contact-sheets`,
      {
        "content-type": "application/json",
        authorization: `Bearer ${activeToken}`,
      },
      sheetPayload
    );

    if (createSheetRes.status === 401 && orderOsUserId) {
      const waRefreshToken = await getRefreshTokenForUser(orderOsUserId);
      if (waRefreshToken) {
        const refreshed = await refreshWhatsAppToken(orderOsUserId, waRefreshToken);
        if (refreshed.token) {
          activeToken = refreshed.token;
          createSheetRes = await requestWhatsAppApi(
            "POST",
            `${targetBase}/contact-sheets`,
            {
              "content-type": "application/json",
              authorization: `Bearer ${activeToken}`,
            },
            sheetPayload
          );
        }
      }
    }

    waToken = activeToken;

    if (!createSheetRes.ok || !createSheetRes.data?.data?.id) {
      const errMsg =
        createSheetRes.data?.message ||
        createSheetRes.data?.error ||
        `Failed to create contact sheet (${createSheetRes.status})`;
      throw new Error(errMsg);
    }

    const sheet = createSheetRes.data.data;

    const sheetRows = contacts.map((c) => ({
      Name: String(c.name || "").trim() || "Customer",
      Phone: String(c.phone || "").trim(),
      ASIN: String(c.asin || "").trim(),
    }));
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Contacts");
    const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const multipart = buildMultipartFormBody(
      { sheetId: sheet.id },
      {
        fieldName: "file",
        filename: `${sheet.name}.xlsx`,
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: xlsxBuffer,
      }
    );

    const uploadRes = await requestWhatsAppApi(
      "POST",
      `${targetBase}/contacts/upload`,
      {
        "content-type": multipart.contentType,
        authorization: `Bearer ${waToken}`,
      },
      multipart.body
    );

    if (!uploadRes.ok) {
      const errMsg =
        uploadRes.data?.message ||
        uploadRes.data?.error ||
        `Failed to upload contacts (${uploadRes.status})`;
      throw new Error(errMsg);
    }

    const uploadData = uploadRes.data || {};
    emitWhatsAppCampaignEvent(
      orderOsUserId,
      "whatsapp:thankyouCampaignCompleted",
      {
        jobId,
        sheetId: sheet.id,
        sheetName: sheet.name,
        totalProcessed:
          Number(uploadData.totalProcessed || 0) || contacts.length,
        asinProcessedCount: Number(uploadData.asinProcessedCount || 0),
        asinTemplatesCreated: Number(uploadData.asinTemplatesCreated || 0),
        autoDispatchedCampaigns: Number(uploadData.autoDispatchedCampaigns || 0),
        autoDispatchedRecipients: Number(
          uploadData.autoDispatchedRecipients || 0
        ),
      }
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to create contact sheet and send WhatsApp campaign.";
    console.error("[WhatsApp Thankyou Campaign Background Error]:", message);
    emitWhatsAppCampaignEvent(
      orderOsUserId,
      "whatsapp:thankyouCampaignFailed",
      {
        jobId,
        sheetName,
        message,
      }
    );
  }
}

router.post("/thankyou-campaign", async (req, res, next) => {
  try {
    const orderOsUserId = await resolveOrderOsUserId(req);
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

    if (!waToken) {
      return res.status(401).json({
        success: false,
        message: "WhatsApp Messaging account is not connected.",
      });
    }

    const rawContacts = Array.isArray(req.body?.contacts)
      ? req.body.contacts
      : [];
    const validContacts = rawContacts.filter((c) =>
      Boolean(c && typeof c.phone === "string" && c.phone.trim())
    );

    if (validContacts.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid customer contacts with phone numbers found.",
      });
    }

    const username = String(req.body?.username || "OrderOS").trim() || "OrderOS";
    const batchLabel =
      String(req.body?.batchLabel || "Selected Batch").trim() || "Selected Batch";

    const now = new Date();
    const dateLabel = now.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    const timeSuffix = now.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    });
    const baseName = `${username}_${dateLabel}`.slice(0, 86);
    const sheetName = `${baseName} (${timeSuffix})`.slice(0, 100);
    const jobId = crypto.randomUUID();
    const targetBase = getTargetBaseUrl();

    res.status(202).json({
      success: true,
      queued: true,
      data: {
        jobId,
        sheetName,
        totalContacts: validContacts.length,
      },
    });

    void processThankyouCampaignInBackground({
      jobId,
      orderOsUserId,
      waToken,
      targetBase,
      sheetName,
      batchLabel,
      contacts: validContacts,
    });
  } catch (err) {
    next(err);
  }
});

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

  let waToken = null;
  let waRefreshToken = null;
  if (orderOsUserId) {
    try {
      const conn = await getConnectionForUser(orderOsUserId);
      waToken = conn?.waToken || null;
      waRefreshToken =
        conn?.waRefreshToken || (await getRefreshTokenForUser(orderOsUserId));
    } catch {
      waToken = null;
      waRefreshToken = null;
    }
  } else {
    waToken = req.cookies?.[COOKIE_NAME] || null;
    waRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] || null;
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
    const refreshToken =
      parsedJson?.data?.refreshToken || parsedJson?.refreshToken || null;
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
        await upsertConnectionForUser(orderOsUserId, user, token, refreshToken);
      } catch (err) {
        console.error("Failed to save WhatsAppConnection:", err);
      }
    }

    res.cookie(COOKIE_NAME, token, {
      ...getCookieOptions(req),
      maxAge: COOKIE_MAX_AGE_MS,
    });
    if (refreshToken) {
      res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
        ...getCookieOptions(req),
        maxAge: REFRESH_COOKIE_MAX_AGE_MS,
      });
    }

    return res.status(200).json({
      success: true,
      message: parsedJson.message || "External login successful",
      data: { user },
    });
  }

  let refreshPermanentFailure = false;
  const canRetryBody =
    ["GET", "HEAD", "DELETE"].includes(req.method) || isJson;
  if (upstreamRes.status === 401 && waRefreshToken && canRetryBody) {
    const refreshed = await refreshWhatsAppToken(orderOsUserId, waRefreshToken);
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
        upstreamRes = await forwardToWhatsApp(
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

  // Normalize /auth/me response to { success: true, data: user }
  if (req.method === "GET" && req.path === "/auth/me") {
    if (
      (upstreamRes.status === 401 || upstreamRes.status === 404) &&
      (!waRefreshToken || refreshPermanentFailure || upstreamRes.status === 404)
    ) {
      if (orderOsUserId) {
        await deleteConnectionForUser(orderOsUserId).catch(() => {});
      }
      res.clearCookie(COOKIE_NAME, getCookieOptions(req));
      res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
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
