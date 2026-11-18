import axios from "axios";
import { v4 as uuidv4 } from "uuid";
import { LWA_TOKEN_URL, SP_API_REGIONS, MARKETPLACE_IDS } from "../common/constants.js";
import { decryptToken } from "../common/crypto.js";
import { amazonLogger } from "../common/logger.js";
import prisma from "../../../config/prisma.js";

// Cache LWA Access Tokens in memory to prevent unnecessary token exchange calls
// Key: marketplaceAccountId, Value: { accessToken, expiresAt }
const tokenCache = new Map();

/**
 * Normalizes Amazon SP-API error responses into human-readable Error instances.
 */
export function normalizeAmazonError(error, context = "") {
  if (error.response?.data?.errors && Array.isArray(error.response.data.errors)) {
    const errorDetails = error.response.data.errors
      .map((e) => `[${e.code}] ${e.message}${e.details ? ` (${e.details})` : ""}`)
      .join(" | ");
    const err = new Error(`Amazon SP-API Error ${context}: ${errorDetails}`);
    err.status = error.response.status;
    err.amazonErrors = error.response.data.errors;
    return err;
  }

  const status = error.response?.status;
  const msg = error.response?.data?.message || error.message;
  const err = new Error(`Amazon SP-API Request Failed ${context} (Status ${status}): ${msg}`);
  err.status = status;
  return err;
}

/**
 * Retrieves a valid LWA Access Token for a MarketplaceAccount.
 * Checks memory cache first; refreshes via Amazon LWA if expired or expiring within 5 minutes.
 */
export async function getLwaAccessToken(marketplaceAccountId) {
  const cached = tokenCache.get(marketplaceAccountId);
  const now = Date.now();

  // If token is cached and valid for at least 5 more minutes, reuse it
  if (cached && cached.expiresAt > now + 5 * 60 * 1000) {
    return cached.accessToken;
  }

  // Fetch connection from database
  const connection = await prisma.marketplaceConnection.findUnique({
    where: { marketplaceAccountId },
    include: { marketplaceAccount: true },
  });

  if (!connection) {
    throw new Error(`Marketplace connection not found for account ${marketplaceAccountId}`);
  }

  // Resolve refresh token (prefer encryptedRefreshToken column, fallback to credentials.refreshToken)
  let rawRefreshToken = null;
  if (connection.encryptedRefreshToken) {
    rawRefreshToken = decryptToken(connection.encryptedRefreshToken);
  } else if (connection.credentials && typeof connection.credentials === "object") {
    const creds = connection.credentials;
    if (creds.encryptedRefreshToken) {
      rawRefreshToken = decryptToken(creds.encryptedRefreshToken);
    } else if (creds.refreshToken) {
      rawRefreshToken = creds.refreshToken;
    }
  }

  if (!rawRefreshToken) {
    throw new Error(`No refresh token available for Amazon seller account ${connection.marketplaceAccount?.sellerName || marketplaceAccountId}. Please reconnect your account.`);
  }

  const clientId = process.env.AMAZON_LWA_CLIENT_ID;
  const clientSecret = process.env.AMAZON_LWA_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("AMAZON_LWA_CLIENT_ID or AMAZON_LWA_CLIENT_SECRET is not configured on the server.");
  }

  try {
    amazonLogger.info(`Refreshing LWA Access Token for seller account ${marketplaceAccountId}`);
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
        timeout: 15000,
      }
    );

    const { access_token, expires_in } = res.data;
    const expiresAt = now + (Number(expires_in) || 3600) * 1000;

    tokenCache.set(marketplaceAccountId, {
      accessToken: access_token,
      expiresAt,
    });

    // Update connection status in DB to CONNECTED if it was in error
    if (connection.status !== "CONNECTED") {
      await prisma.marketplaceConnection.update({
        where: { id: connection.id },
        data: { status: "CONNECTED", lastConnectedAt: new Date(), lastError: null },
      });
    }

    return access_token;
  } catch (error) {
    const amazonErr = normalizeAmazonError(error, "LWA Token Refresh");
    amazonLogger.error("Failed to refresh LWA access token", { marketplaceAccountId, error: amazonErr.message });

    // Mark connection failed if refresh token is invalid or revoked
    if (error.response?.status === 400 || error.response?.status === 401) {
      await prisma.marketplaceConnection.update({
        where: { id: connection.id },
        data: {
          status: "FAILED",
          lastError: `Amazon Authorization Expired: ${amazonErr.message}. Please reconnect your seller account.`,
        },
      });
      await prisma.marketplaceAccount.update({
        where: { id: marketplaceAccountId },
        data: { connectionStatus: "FAILED" },
      });
    }
    throw amazonErr;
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
  data = null,
  headers = {},
  region = null,
  maxRetries = 3,
  timeout = 30000,
}) {
  // Determine endpoint base URL
  let regionKey = region;
  if (!regionKey) {
    const connection = await prisma.marketplaceConnection.findUnique({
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
      const accessToken = await getLwaAccessToken(marketplaceAccountId);

      const requestHeaders = {
        "x-amz-access-token": accessToken,
        "x-amzn-requestid": correlationId,
        "User-Agent": "ChkudiOrderOS/1.0 (Language=JavaScript; Platform=NodeJS)",
        "Content-Type": "application/json",
        ...headers,
      };

      const response = await axios({
        method,
        url: fullUrl,
        params,
        data,
        headers: requestHeaders,
        timeout,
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

      throw normalizeAmazonError(error, `[${method} ${path}]`);
    }
  }
}
