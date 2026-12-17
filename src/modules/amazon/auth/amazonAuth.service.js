import { clearAmazonToken, connectionAlert } from "../client/spApiClient.js";
import { isSellerApproved } from "./privatePolicy.js";
import { publicConfig } from "./publicPolicy.js";
import axios from "axios";
import prisma from "../../../config/prisma.js";
import { LWA_TOKEN_URL, SP_API_REGIONS, MARKETPLACE_IDS } from "../common/constants.js";
import { encryptToken, generateOAuthState, verifyOAuthState } from "../common/crypto.js";
import { amazonLogger } from "../common/logger.js";
import { executeSpApiRequest, normalizeAmazonError } from "../client/spApiClient.js";

/**
 * Generates the official Amazon Seller Central authorization URL.
 */
export function generateAmazonAuthUrl({ userId, marketplaceAccountId = null, region = "EU", isBeta = false }) {
  const appId = process.env.AMAZON_SP_API_APP_ID;
  if (!appId) {
    throw new Error("AMAZON_SP_API_APP_ID is not configured in environment variables.");
  }

  const regionKey = (region || "EU").toUpperCase();
  const regionConfig = SP_API_REGIONS[regionKey] || SP_API_REGIONS.EU;
  const sellerCentralHost = regionConfig.sellerCentralHost;

  const state = generateOAuthState({ userId, marketplaceAccountId, region: regionKey });

  // Official Amazon SP-API Authorization URL format
  const baseUrl = `https://${sellerCentralHost}/apps/authorize/consent`;
  const params = new URLSearchParams({
    application_id: appId,
    state,
  });

  // If application is in draft/beta or testing mode, append version=beta
  if (isBeta || process.env.AMAZON_SP_API_BETA === "true") {
    params.append("version", "beta");
  }

  return {
    url: `${baseUrl}?${params.toString()}`,
    state,
    region: regionKey,
  };
}

/**
 * Handles the OAuth callback from Amazon Seller Central.
 * Exchanges spapi_oauth_code for LWA tokens, stores encrypted refresh token,
 * retrieves seller marketplace participations, and updates connection models.
 */
export async function handleAmazonOAuthCallback({ code, state, sellingPartnerId }) {
  if (!code) {
    throw new Error("Missing authorization code (spapi_oauth_code) from Amazon callback.");
  }

  // 1. Validate and decode signed CSRF state
  const decodedState = verifyOAuthState(state);
  const { userId, marketplaceAccountId, region } = decodedState;

  const clientId = process.env.AMAZON_LWA_CLIENT_ID;
  const clientSecret = process.env.AMAZON_LWA_CLIENT_SECRET;
  const redirectUri = process.env.AMAZON_OAUTH_REDIRECT_URI;

  if (!redirectUri || !clientId || !clientSecret) {
    throw new Error("AMAZON_LWA_CLIENT_ID or AMAZON_LWA_CLIENT_SECRET is not configured on the server.");
  }

  // 2. Exchange authorization code for LWA Refresh Token
  amazonLogger.info("Exchanging Amazon OAuth code for LWA refresh token", { userId, sellingPartnerId });

  let tokenResponse;
  try {
    tokenResponse = await axios.post(
      LWA_TOKEN_URL,
      new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: 15000, maxRedirects: 0,
      }
    );
  } catch (error) {
    throw normalizeAmazonError(error, "OAuth Code Exchange");
  }

  const { refresh_token, access_token, expires_in, token_type } = tokenResponse.data;
  if (!refresh_token) {
    throw new Error("No refresh_token returned by Amazon in code exchange response.");
  }

  // 3. Encrypt the refresh token using AES-256-GCM
  const encryptedRefreshToken = encryptToken(refresh_token);

  // 4. Ensure the AMAZON Marketplace record exists
  let amazonMarketplace = await prisma.marketplace.findUnique({
    where: { marketplaceCode: "AMAZON" },
  });

  if (!amazonMarketplace) {
    amazonMarketplace = await prisma.marketplace.create({
      data: {
        marketplaceCode: "AMAZON",
        marketplaceName: "Amazon",
        description: "Amazon Selling Partner API (SP-API) Integration",
        isActive: true,
        displayOrder: 1,
      },
    });
  }

  // 5. Create or update MarketplaceAccount
  let account;
  const sellerId = sellingPartnerId;
  if (!sellerId) throw new Error("Missing Amazon seller ID.");

  if (marketplaceAccountId) {
    account = await prisma.marketplaceAccount.findFirst({
      where: { id: marketplaceAccountId, userId, marketplaceId: amazonMarketplace.id },
    });
    if (!account || (account.amazonSellerId || account.sellerCode) !== sellerId) throw new Error("Account mismatch.");
  }

  if (!account) {
    // Check if account with same sellerCode already exists for this user
    account = await prisma.marketplaceAccount.findFirst({
      where: {
        userId,
        marketplaceId: amazonMarketplace.id,
        sellerCode: sellerId,
      },
    });
  }

  if (!account) {
    // Create new MarketplaceAccount
    account = await prisma.marketplaceAccount.create({
      data: {
        userId,
        marketplaceId: amazonMarketplace.id,
        sellerName: `Amazon Seller (${sellerId})`,
        sellerCode: sellerId,
        displayName: `Amazon Store (${sellerId})`,
        amazonSellerId: sellerId,
        isActive: true,
        connectionStatus: "CONNECTED",
      },
    });
  } else {
    // Update existing MarketplaceAccount
    account = await prisma.marketplaceAccount.update({
      where: { id: account.id },
      data: {
        sellerCode: sellerId,
        amazonSellerId: sellerId,
        isActive: true,
        connectionStatus: "CONNECTED",
      },
    });
  }

  // 6. Create or update MarketplaceConnection
  const credentialsJson = {
    connectedAt: new Date().toISOString(),
    tokenType: token_type || "bearer",
  };

  const connectionData = {
    encryptedRefreshToken,
    credentials: credentialsJson,
    status: "CONNECTED",
    marketplaceRegion: region || "EU",
    authorizedAt: new Date(),
    lastConnectedAt: new Date(),
    lastError: null,
    tokenMetadata: {
      tokenType: token_type,
      issuedAt: new Date().toISOString(),
    },
  };

  const existingConnection = await prisma.marketplaceConnection.findUnique({
    where: { marketplaceAccountId: account.id },
  });

  if (existingConnection) {
    await prisma.marketplaceConnection.update({
      where: { id: existingConnection.id },
      data: connectionData,
    });
  } else {
    await prisma.marketplaceConnection.create({
      data: {
        marketplaceAccountId: account.id,
        ...connectionData,
      },
    });
  }

  // 7. Discover seller marketplace participations via SP-API Sellers API
  try {
    await syncSellerMarketplaceParticipations(account.id, access_token);
  } catch (syncErr) {
    amazonLogger.warn("Failed to retrieve marketplace participations immediately after OAuth", {
      error: syncErr.message,
    });
  }

  // Record initial successful sync log
  await prisma.amazonSyncLog.create({
    data: {
      userId,
      marketplaceAccountId: account.id,
      syncType: "AUTH_CONNECT",
      status: "SUCCESS",
      itemsProcessed: 1,
      itemsCreated: 1,
      details: {
        sellerId,
        region,
        authorizedAt: new Date().toISOString(),
      },
      triggeredBy: "MANUAL",
    },
  });

  return {
    success: true,
    account,
    sellerId,
  };
}

/**
 * Calls SP-API GET /sellers/v1/marketplaceParticipations to retrieve the active marketplaces
 * that this selling partner is authorized to sell in, and saves them to AmazonSellerMarketplace.
 */
export async function syncSellerMarketplaceParticipations(marketplaceAccountId, directAccessToken = null) {
  const account = await prisma.marketplaceAccount.findUnique({
    where: { id: marketplaceAccountId },
    include: { connection: true },
  });

  if (!account || !account.connection) {
    throw new Error("Account or connection not found.");
  }

  const customHeaders = directAccessToken ? { "x-amz-access-token": directAccessToken } : {};

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: "/sellers/v1/marketplaceParticipations",
    headers: customHeaders,
  });

  return saveParticipations(prisma, marketplaceAccountId, response.payload || []);
}

export async function saveParticipations(db, marketplaceAccountId, participations, preferredId) {
  let defaultMarketplaceId = null;

  for (const item of participations) {
    const marketplace = item.marketplace;
    const participation = item.participation;

    if (!marketplace) continue;

    if (!defaultMarketplaceId && participation?.isParticipating) {
      defaultMarketplaceId = marketplace.id;
    }

    await db.amazonSellerMarketplace.upsert({
      where: {
        marketplaceAccountId_marketplaceId: {
          marketplaceAccountId,
          marketplaceId: marketplace.id,
        },
      },
      create: {
        marketplaceAccountId,
        marketplaceId: marketplace.id,
        countryCode: marketplace.countryCode || "UNKNOWN",
        name: marketplace.name || `Amazon (${marketplace.countryCode})`,
        currency: marketplace.defaultCurrencyCode || "INR",
        domainName: marketplace.domainName,
        isParticipating: Boolean(participation?.isParticipating),
        hasSuspendedListings: Boolean(participation?.hasSuspendedListings),
      },
      update: {
        countryCode: marketplace.countryCode || "UNKNOWN",
        name: marketplace.name || `Amazon (${marketplace.countryCode})`,
        currency: marketplace.defaultCurrencyCode || "INR",
        domainName: marketplace.domainName,
        isParticipating: Boolean(participation?.isParticipating),
        hasSuspendedListings: Boolean(participation?.hasSuspendedListings),
      },
    });
  }

  if (defaultMarketplaceId) {
    await db.marketplaceConnection.update({
      where: { marketplaceAccountId },
      data: { defaultMarketplaceId: preferredId || defaultMarketplaceId },
    });
  }

  return participations;
}

/**
 * Disconnects an Amazon Seller Account.
 */
export async function disconnectAmazonAccount(userId, marketplaceAccountId, client = prisma, owner = false, kind = "SELLER") {
  if (!userId || typeof marketplaceAccountId !== "string") throw new Error("Invalid account.");
  await client.$transaction(async (db) => {
    const account = await db.marketplaceAccount.findFirst({
      where: { id: marketplaceAccountId, userId, marketplace: { marketplaceCode: kind === "VENDOR" ? "AMAZON_VENDOR" : "AMAZON" } },
      include: { connection: true },
    });
    if (!account || (account.connection?.userId != null && account.connection.userId !== userId)) {
      throw new Error("Amazon account unavailable.");
    }
    const oauth = account.connection?.tokenMetadata?.source === "PUBLIC_OAUTH";
    if (oauth && !owner) throw Error("Workspace owner required.");
    if (account.connection) await db.marketplaceConnection.update({
      where: { id: account.connection.id },
      data: {
        encryptedRefreshToken: null, credentials: {}, tokenMetadata: oauth ? account.connection.tokenMetadata : {}, grantedPermissions: [],
        authorizedAt: null, status: "NOT_CONNECTED", lastError: null,
      },
    });
    await db.marketplaceAccount.update({
      where: { id: account.id, userId }, data: { connectionStatus: "NOT_CONNECTED" },
    });
    await db.amazonSyncLog.create({ data: {
      userId, marketplaceAccountId, syncType: "AUTH_DISCONNECT", status: "SUCCESS",
      itemsProcessed: 1, triggeredBy: "MANUAL",
    } });
  }, { isolationLevel: "Serializable" });
  clearAmazonToken(marketplaceAccountId);
  return { success: true, message: "Amazon account disconnected successfully." };
}

/**
 * Returns connection and token health status for all Amazon seller accounts of a user.
 */
export async function getAmazonAccountsStatus(userId) {
  const amazonMarketplace = await prisma.marketplace.findUnique({
    where: { marketplaceCode: "AMAZON" },
  });

  if (!amazonMarketplace) {
    return [];
  }

  const accounts = await prisma.marketplaceAccount.findMany({
    where: {
      userId,
      marketplaceId: amazonMarketplace.id,
    },
    include: {
      connection: true,
      sellerMarketplaces: true,
      _count: {
        select: {
          orders: true,
          syncLogs: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return accounts.map((acc) => {
    const approvedOnThisServer = acc.connection?.tokenMetadata?.source === "PUBLIC_OAUTH"
      ? !!publicConfig("SELLER") : isSellerApproved(acc.userId, acc.amazonSellerId || acc.sellerCode);
    return {
      id: acc.id,
      sellerName: acc.sellerName,
      sellerCode: acc.sellerCode,
      amazonSellerId: acc.amazonSellerId || acc.sellerCode,
      displayName: acc.displayName || acc.sellerName,
      isActive: acc.isActive,
      connectionStatus: acc.connectionStatus,
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt,
      connection: acc.connection
        ? {
            status: acc.connection.status,
            publicOAuth: acc.connection.tokenMetadata?.source === "PUBLIC_OAUTH",
            marketplaceRegion: acc.connection.marketplaceRegion,
            defaultMarketplaceId: acc.connection.defaultMarketplaceId,
            authorizedAt: acc.connection.authorizedAt,
            lastConnectedAt: acc.connection.lastConnectedAt,
            lastSyncAt: acc.connection.lastSyncAt,
            lastOrderSyncAt: acc.connection.lastOrderSyncAt,
            lastInventorySyncAt: acc.connection.lastInventorySyncAt,
            lastProductSyncAt: acc.connection.lastProductSyncAt,
            approvedOnThisServer,
            lastError: connectionAlert(acc.connection.lastError, approvedOnThisServer),
            hasRefreshToken: Boolean(acc.connection.encryptedRefreshToken),
          }
        : null,
      marketplaces: acc.sellerMarketplaces.map((m) => ({
        marketplaceId: m.marketplaceId,
        countryCode: m.countryCode,
        name: m.name,
        currency: m.currency,
        domainName: m.domainName,
        isParticipating: m.isParticipating,
      })),
      stats: {
        totalOrders: acc._count.orders,
        totalSyncLogs: acc._count.syncLogs,
      },
    };
  });
}
