import http from "http";
import https from "https";
import { Router } from "express";

const router = Router();

const COOKIE_NAME = "msa_token";
const COOKIE_PATH = "/api/v1/marketing-saas";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function getTargetBaseUrl() {
  return (
    process.env.MARKETING_SAAS_API_URL ||
    "https://marketing-saas-backend-eight.vercel.app/api/v1"
  ).replace(/\/+$/, "");
}

function getCookieOptions() {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    path: COOKIE_PATH,
  };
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

router.post("/auth/logout", (req, res) => {
  res.clearCookie(COOKIE_NAME, getCookieOptions());
  res.status(200).json({ success: true });
});

router.use(async (req, res) => {
  const subPath = req.url.replace(/^\/+/, "");
  const targetBase = getTargetBaseUrl();
  const targetUrl = `${targetBase}/${subPath}`;

  const headers = {};
  if (req.headers["content-type"]) {
    headers["content-type"] = req.headers["content-type"];
  }
  if (req.headers["content-length"]) {
    headers["content-length"] = req.headers["content-length"];
  }

  const msaToken = req.cookies?.[COOKIE_NAME];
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

  // Exchange one-time code and store JWT strictly in an HttpOnly cookie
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

    res.cookie(COOKIE_NAME, parsedJson.data.token, {
      ...getCookieOptions(),
      maxAge: COOKIE_MAX_AGE_MS,
    });

    return res.status(200).json({
      success: true,
      message: parsedJson.message || "External login successful",
      data: { user: parsedJson.data.user },
    });
  }

  if (
    req.path === "/auth/me" &&
    (upstreamRes.status === 401 || upstreamRes.status === 404)
  ) {
    res.clearCookie(COOKIE_NAME, getCookieOptions());
  }

  res.setHeader("content-type", upstreamRes.contentType);
  return res.status(upstreamRes.status).send(upstreamRes.body);
});

export default router;
