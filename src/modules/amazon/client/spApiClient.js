import axios from "axios";
import { v4 as uuidv4 } from "uuid";
import { LWA_TOKEN_URL, SP_API_REGIONS } from "../common/constants.js";
import { createHash } from "node:crypto";
import { assertApproved } from "../auth/privatePolicy.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { decryptToken, getEncryptionKey } from "../common/crypto.js";
import { amazonLogger } from "../common/logger.js";
import prisma from "../../../config/prisma.js";

// Cache LWA Access Tokens in memory to prevent unnecessary token exchange calls
// Key: marketplaceAccountId, Value: { accessToken, expiresAt }
const tokenCache = new Map();

const connectionMessages = {
  key: "Cannot decrypt Amazon credentials. Check the server encryption key.",
  seller: "Amazon seller is not approved in this server's configuration.",
  inactive: "Inactive Amazon connection.",
  lwa: "Check the server's Amazon LWA credentials.",
};

class AmazonConnectionError extends Error {
  constructor(reason) {
    super(connectionMessages[reason]);
    this.statusCode = 503;
  }
}

// Only expose known diagnostics. Historical errors may contain internal details.
export function connectionAlert(lastError, approvedOnThisServer) {
  if (approvedOnThisServer === false) return connectionMessages.seller;
  if (!lastError) return null;
  if (approvedOnThisServer && lastError.endsWith(connectionMessages.seller)) {
    return "This API server approves the seller. A previous sync was blocked. Check the sync worker configuration and retry.";
  }
  return Object.values(connectionMessages).find(message => lastError.endsWith(message))
    || "Amazon connection error";
}

/**
 * Normalizes Amazon SP-API error responses into human-readable Error instances.
 */
export function normalizeAmazonError(error, context = "") {
  if (error instanceof AmazonConnectionError) return error;
  const status = error.response?.status ?? error.status;
  const err = new Error("Amazon request failed " + context + (Number.isInteger(status) ? " (HTTP " + status + ")" : ""));
  err.status = status;
  return err;
}

export function clearAmazonToken(id) {
  tokenCache.delete(id);
}

export async function getLwaAccessToken(marketplaceAccountId, db = prisma) {
  // Check current authorization even on cache hits across multiple workers.
  const connection = await db.marketplaceConnection.findUnique({
    where: { marketplaceAccountId },
    include: { marketplaceAccount: { include: {
      marketplace: true, user: { select: { isActive: true, isLocked: true, isVerified: true } },
    } } },
  });
  const account = connection?.marketplaceAccount;
  if (!account?.isActive || !account.user.isActive || account.user.isLocked || !account.user.isVerified ||
      !account.marketplace.isActive || account.marketplace.marketplaceCode !== "AMAZON" ||
      (connection.userId != null && connection.userId !== account.userId) ||
      connection.environment !== "PRODUCTION" || connection.status !== "CONNECTED" ||
      account.connectionStatus !== "CONNECTED" || !connection.encryptedRefreshToken) {
    clearAmazonToken(marketplaceAccountId);
    throw new AmazonConnectionError("inactive");
  }
  const oauth = connection.tokenMetadata?.source === "PUBLIC_OAUTH";
  const config = oauth ? publicConfig("SELLER") : undefined;
  try {
    if (oauth) {
      if (!config || connection.userId !== account.userId) throw Error();
    } else assertApproved(account.userId, account.amazonSellerId || account.sellerCode);
  } catch {
    clearAmazonToken(marketplaceAccountId);
    throw new AmazonConnectionError("seller");
  }
  let fingerprint;
  try {
    fingerprint = createHash("sha256").update(getEncryptionKey()).update(connection.encryptedRefreshToken)
      .update(JSON.stringify([config?.appId, config?.clientId, account.userId, account.sellerCode])).digest("hex");
  } catch {
    clearAmazonToken(marketplaceAccountId);
    throw new AmazonConnectionError("key");
  }
  const cached = tokenCache.get(marketplaceAccountId);
  if (cached?.fingerprint === fingerprint && cached.expiresAt > Date.now() + 300000) return cached.accessToken;
  let refreshToken;
  try {
    refreshToken = oauth ? readPublicToken(config, account, connection) : decryptToken(connection.encryptedRefreshToken);
  } catch {
    clearAmazonToken(marketplaceAccountId);
    throw new AmazonConnectionError("key");
  }
  let token;
  try {
    token = await exchangeRefreshToken(refreshToken, config);
  } catch (error) {
    clearAmazonToken(marketplaceAccountId);
    if (error.revoked) {
      await db.$transaction(async tx => {
        const changed = await tx.marketplaceConnection.updateMany({
          where: { id: connection.id, updatedAt: connection.updatedAt, status: "CONNECTED" },
          data: { status: "FAILED", lastError: "Amazon authorization expired. Reconnect." },
        });
        if (changed.count) await tx.marketplaceAccount.updateMany({
          where: { id: marketplaceAccountId, userId: account.userId, connectionStatus: "CONNECTED" },
          data: { connectionStatus: "FAILED" },
        });
      });
    }
    throw error;
  }
  tokenCache.set(marketplaceAccountId, { ...token, fingerprint });
  return token.accessToken;
}

export async function exchangeRefreshToken(rawRefreshToken, config) {
  const now = Date.now();
  const clientId = config?.clientId ?? process.env.AMAZON_LWA_CLIENT_ID;
  const clientSecret = config?.clientSecret ?? process.env.AMAZON_LWA_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new AmazonConnectionError("lwa");
  }

  try {
    const res = await axios.post(
      LWA_TOKEN_URL,
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: rawRefreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: 15000, maxRedirects: 0,
      }
    );

    const { access_token, expires_in } = res.data;
    if (typeof access_token !== "string" || !access_token.trim() || !(Number(expires_in) > 0)) {
      throw new Error("Invalid LWA response");
    }
    return { accessToken: access_token, expiresAt: now + Number(expires_in) * 1000 };
  } catch (error) {
    const sanitized = normalizeAmazonError(error, "LWA Token Refresh");
    sanitized.revoked = error.response?.data?.error === "invalid_grant";
    throw sanitized;
  }
}

/**
 * Core Amazon SP-API Client.
 * Automatically injects LWA token, sets headers, handles rate limits, and retries with backoff & jitter.
 */
export async function executeSpApiRequest({
  marketplaceAccountId,
  method = "GET",
  path,
  params = {},
  data,
  headers = {},
  region = null,
  maxRetries = 3,
  timeout = 30000,
}, db = prisma) {
  // Determine endpoint base URL
  let regionKey = region;
  if (!regionKey) {
    const connection = await db.marketplaceConnection.findUnique({
      where: { marketplaceAccountId },
      select: { marketplaceRegion: true },
    });
    regionKey = connection?.marketplaceRegion || "EU";
  }

  const regionConfig = SP_API_REGIONS[regionKey.toUpperCase()] || SP_API_REGIONS.EU;
  const baseUrl = regionConfig.endpoint;
  const fullUrl = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  let attempts = 0;
  while (attempts <= maxRetries) {
    attempts++;
    const correlationId = uuidv4();

    try {
      const accessToken = await getLwaAccessToken(marketplaceAccountId, db);

      // Axios serializes null as four bytes with JSON content type. CloudFront rejects GET bodies.
      const hasBody = data != null && !["GET", "HEAD"].includes(method.toUpperCase());
      const requestHeaders = {
        "x-amz-access-token": accessToken,
        "x-amzn-requestid": correlationId,
        "User-Agent": "ChkudiOrderOS/1.0 (Language=JavaScript; Platform=NodeJS)",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
        ...headers,
      };

      const response = await axios({
        method,
        url: fullUrl,
        params,
        ...(hasBody ? { data } : {}),
        headers: requestHeaders,
        timeout, maxRedirects: 0,
      });

      return response.data;
    } catch (error) {
      const status = error.response?.status;
      const isRateLimit = status === 429;
      const isServerError = status >= 500 && status <= 504;
      const shouldRetry = (isRateLimit || isServerError) && attempts <= maxRetries;

      if (shouldRetry) {
        // Exponential backoff with random jitter: (2^attempts * 1000) + random(100, 500) ms
        const backoffMs = Math.pow(2, attempts) * 1000 + Math.floor(Math.random() * 400 + 100);
        amazonLogger.warn(
          `SP-API request throttled or failed with status ${status}. Retrying in ${backoffMs}ms (Attempt ${attempts}/${maxRetries})...`,
          { path, correlationId }
        );
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        continue;
      }

      if (status === 401) clearAmazonToken(marketplaceAccountId);
      throw normalizeAmazonError(error, "SP-API");
    }
  }
}
