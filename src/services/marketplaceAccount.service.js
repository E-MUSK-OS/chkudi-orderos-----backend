import crypto from "crypto";
import prisma from "../config/prisma.js";

import {
  createMarketplaceAccount,
  getMarketplaceAccountById,
  getMarketplaceAccountBySellerCode,
  getMarketplaceAccounts,
  updateMarketplaceAccount,
  deleteMarketplaceAccount,
} from "../repositories/marketplaceAccount.repository.js";

import {
  getMarketplaceById,
} from "../repositories/marketplace.repository.js";

// ==================================================================================
// ======================= CREATE MARKETPLACE ACCOUNT ===============================
// ==================================================================================

export const createMarketplaceAccountService = async (
  userId,
  data
) => {

  // ======================================================
  // Marketplace Exists
  // ======================================================

  const marketplace = await getMarketplaceById(
    data.marketplaceId
  );

  if (!marketplace) {
    throw new Error("Marketplace not found.");
  }

  // ======================================================
  // Duplicate Seller Code
  // ======================================================

  const existingAccount =
    await getMarketplaceAccountBySellerCode(
      userId,
      data.marketplaceId,
      data.sellerCode
    );

  if (existingAccount) {
    throw new Error(
      "Seller code already exists for this marketplace."
    );
  }

  // ======================================================
  // Create
  // ======================================================

  return await createMarketplaceAccount({
    ...data,
    userId,
  });
};

// ==================================================================================
// ======================= GET MARKETPLACE ACCOUNTS ================================
// ==================================================================================

import { encryptToken, decryptToken } from "../modules/amazon/common/crypto.js";

function encryptMyntraSecret(secret) {
  if (!secret) return "";
  if (String(secret).startsWith("enc:")) return String(secret);
  return `enc:${encryptToken(String(secret))}`;
}

function decryptMyntraSecret(stored) {
  if (!stored) return "";
  const val = String(stored);
  if (val.startsWith("enc:")) {
    return decryptToken(val.slice(4)) || "";
  }
  return val;
}

function sanitizeMarketplaceAccountForClient(acc) {
  if (!acc?.connection?.credentials || typeof acc.connection.credentials !== "object") {
    return acc;
  }
  const creds = acc.connection.credentials;
  const rawMerchant = String(creds.merchantId || "").trim();
  const maskedMerchantId =
    rawMerchant.length > 4
      ? `${rawMerchant.slice(0, 2)}${".".repeat(rawMerchant.length - 4)}${rawMerchant.slice(-2)}`
      : rawMerchant;

  const decryptedSecretKey = decryptMyntraSecret(creds.secretKey);

  return {
    ...acc,
    connection: {
      ...acc.connection,
      credentials: {
        ...(maskedMerchantId ? { merchantId: maskedMerchantId } : {}),
        ...(decryptedSecretKey ? { secretKey: decryptedSecretKey } : {}),
        ...(creds.tenantKey ? { tenantKey: creds.tenantKey } : {}),
      },
    },
  };
}

export const getMarketplaceAccountsService = async (
  userId,
  query
) => {
  const res = await getMarketplaceAccounts({
    ...query,
    userId,
  });
  if (Array.isArray(res?.marketplaceAccounts)) {
    return {
      ...res,
      marketplaceAccounts: res.marketplaceAccounts.map(sanitizeMarketplaceAccountForClient),
    };
  }
  if (Array.isArray(res?.accounts)) {
    return {
      ...res,
      accounts: res.accounts.map(sanitizeMarketplaceAccountForClient),
    };
  }
  if (Array.isArray(res)) {
    return res.map(sanitizeMarketplaceAccountForClient);
  }
  return res;
};

// ==================================================================================
// ====================== GET MARKETPLACE ACCOUNT BY ID ============================
// ==================================================================================

export const getMarketplaceAccountByIdService = async (
  id,
  userId
) => {

  const account =
    await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  return sanitizeMarketplaceAccountForClient(account);
};

// ==================================================================================
// ======================= UPDATE MARKETPLACE ACCOUNT ===============================
// ==================================================================================

export const updateMarketplaceAccountService = async (
  id,
  userId,
  data
) => {

  const account =
    await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  // ======================================================
  // Duplicate Seller Code
  // ======================================================

  if ((data.marketplaceId && data.marketplaceId !== account.marketplaceId && (account.connection || account.amazonSellerId)) ||
      (account.marketplace.marketplaceCode === "AMAZON" && (account.connection || account.amazonSellerId) &&
       data.sellerCode && data.sellerCode !== account.sellerCode)) {
    throw new Error("Cannot change a linked marketplace or Amazon seller.");
  }

  if (data.sellerCode) {

    const existing =
      await getMarketplaceAccountBySellerCode(
        userId,
        account.marketplaceId,
        data.sellerCode
      );

    if (existing && existing.id !== id) {
      throw new Error(
        "Seller code already exists."
      );
    }
  }

  return await updateMarketplaceAccount(id, data);
};

// ==================================================================================
// ======================= DELETE MARKETPLACE ACCOUNT ===============================
// ==================================================================================

export const deleteMarketplaceAccountService = async (
  id,
  userId
) => {

  const account =
    await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  return await deleteMarketplaceAccount(id);
};

// ==================================================================================
// ====================== TOGGLE MARKETPLACE STATUS ================================
// ==================================================================================

export const toggleMarketplaceAccountStatusService =
  async (id, userId) => {

    const account =
      await getMarketplaceAccountById(id);

    if (!account) {
      throw new Error("Marketplace account not found.");
    }

    if (account.userId !== userId) {
      throw new Error("Unauthorized.");
    }

    return await updateMarketplaceAccount(id, {
      isActive: !account.isActive,
    });
  };

// ==================================================================================
// ====================== CONNECT MYNTRA ACCOUNT ====================================
// ==================================================================================

export const connectMyntraAccountService = async (
  id,
  userId,
  { secretKey, merchantId }
) => {
  const account = await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  if (account.marketplace.marketplaceCode === "AMAZON") throw new Error("Use private Amazon authorization.");

  // 1. Primary Myntra Integration Endpoints
  // EXACT API URLs:
  // - https://api-integration.myntra.com/authorization/generate_token
  // - https://api-integration.myntra.com/authorization/refresh_token
  const candidateDomains = Array.from(
    new Set(
      [
        process.env.MYNTRA_AUTH_URL
          ? process.env.MYNTRA_AUTH_URL.replace(/\/authorization\/.*$/, "").replace(/\/+$/, "")
          : null,
        "http://pretrtest-neo.myntapi.com",
        "https://mockify.myntrainfo.com",
        "https://api-integration.myntra.com",
      ].filter(Boolean)
    )
  );

  let accessToken = null;
  let refreshToken = null;
  let successGateway = null;
  let lastError = "Failed to authenticate with Myntra.";

  for (const domain of candidateDomains) {
    try {
      console.log(`[Myntra API] Step 1: Calling ${domain}/authorization/generate_token with merchant_id=${merchantId}`);

      // Step A: Call /authorization/generate_token
      const genResponse = await fetch(`${domain}/authorization/generate_token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          secret_key: secretKey,
          "User-Agent": "PostmanRuntime/7.39.0",
        },
        body: JSON.stringify({ merchant_id: merchantId }),
      });

      console.log(`[Myntra API] ${domain}/authorization/generate_token returned HTTP ${genResponse.status}`);

      const genAccessToken = genResponse.headers.get("access_token");
      const genRefreshToken = genResponse.headers.get("refresh_token");

      if (!genResponse.ok || !genAccessToken) {
        let errMsg = "Invalid credentials";
        try {
          const errJson = await genResponse.json();
          errMsg = errJson.statusMessage || errJson.message || errJson.error_code || errMsg;
        } catch {
          const errText = await genResponse.text();
          if (errText) errMsg = errText.slice(0, 150);
        }
        console.warn(`[Myntra API] ${domain} failed: ${errMsg}`);
        lastError = errMsg;
        continue; // Try next gateway if this one rejected test mock credentials
      }

      accessToken = genAccessToken;
      refreshToken = genRefreshToken;
      successGateway = domain;

      // Step B: Call /authorization/refresh_token
      if (refreshToken) {
        try {
          console.log(`[Myntra API] Step 2: Calling ${domain}/authorization/refresh_token with refresh_token & merchant_id=${merchantId}`);

          const refResponse = await fetch(`${domain}/authorization/refresh_token`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              refresh_token: refreshToken,
              "User-Agent": "PostmanRuntime/7.39.0",
            },
            body: JSON.stringify({ merchant_id: merchantId }),
          });

          console.log(`[Myntra API] ${domain}/authorization/refresh_token returned HTTP ${refResponse.status}`);

          const refAccessToken = refResponse.headers.get("access_token");
          const refRefreshToken = refResponse.headers.get("refresh_token");

          if (refResponse.ok && refAccessToken) {
            accessToken = refAccessToken;
            refreshToken = refRefreshToken || refreshToken;
            console.log(`[Myntra API] Successfully refreshed tokens from ${domain}!`);
          }
        } catch (refErr) {
          console.warn("[Myntra API] Warning calling refresh_token:", refErr.message);
        }
      }

      break; // Successfully completed authorization flow
    } catch (domainErr) {
      lastError = domainErr.message;
      console.error(`[Myntra API] Error contacting ${domain}:`, domainErr.message);
    }
  }

  if (!accessToken) {
    throw new Error(lastError);
  }

  // 2. Check if this account already has an existing tenantKey (preserves continuity on reconnect)
  const existingConnection =
    await prisma.marketplaceConnection.findUnique({
      where: { marketplaceAccountId: account.id },
    });

  const existingTenantKey =
    existingConnection?.credentials?.tenantKey ||
    existingConnection?.tokenMetadata?.tenantKey;

  // Generate unique tenantKey tied to user and merchant
  const cleanMerchant = (merchantId || "MCH")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const userSegment = (userId || "USR").slice(-6).toUpperCase();
  const randomHex = crypto.randomBytes(4).toString("hex").toUpperCase();
  const tenantKey =
    existingTenantKey ||
    `TKEY_${cleanMerchant}_${userSegment}_${randomHex}`;

  // Fetch user details for userName column
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fullName: true, email: true, username: true },
  });
  const userName = user?.fullName || user?.email || user?.username || "Unknown User";

  // 3. Persist in Database
  const connectionData = {
    userId,
    userName,
    credentials: {
      merchantId,
      secretKey: encryptMyntraSecret(secretKey),
      tenantKey,
      gateway: successGateway,
    },
    tokenMetadata: {
      tenantKey,
      myntra_Access_token: accessToken,
      myntra_Refresh_token: refreshToken,
      accessToken,
      refreshToken,
      gateway: successGateway,
      connectedAt: new Date().toISOString(),
    },
    encryptedRefreshToken: refreshToken,
    status: "CONNECTED",
    authorizedAt: new Date(),
    lastConnectedAt: new Date(),
    lastError: null,
  };

  // Update MarketplaceAccount status to CONNECTED
  await prisma.marketplaceAccount.update({
    where: { id: account.id },
    data: {
      connectionStatus: "CONNECTED",
    },
  });

  // Upsert MarketplaceConnection
  const connection = await prisma.marketplaceConnection.upsert({
    where: {
      marketplaceAccountId: account.id,
    },
    update: connectionData,
    create: {
      marketplaceAccountId: account.id,
      ...connectionData,
    },
  });

  return {
    myntra_Access_token: accessToken,
    myntra_Refresh_token: refreshToken,
    tenantKey,
    merchantId,
    connectionStatus: "CONNECTED",
    connectionId: connection.id,
  };
};

// ==================================================================================
// ==================== DISCONNECT MARKETPLACE ACCOUNT ==============================
// ==================================================================================

export const disconnectMarketplaceAccountService = async (id, userId) => {
  const account = await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  if (account.marketplace.marketplaceCode === "AMAZON") {
    const { disconnectAmazonAccount } = await import("../modules/amazon/auth/amazonAuth.service.js");
    await disconnectAmazonAccount(userId, id);
    return getMarketplaceAccountById(id);
  }

  await prisma.marketplaceConnection.deleteMany({
    where: {
      marketplaceAccountId: id,
    },
  });

  return await prisma.marketplaceAccount.update({
    where: {
      id,
    },
    data: {
      connectionStatus: "NOT_CONNECTED",
    },
  });
};

// ==================================================================================
// ==================== GET MARKETPLACE CONNECTION ==================================
// ==================================================================================

export const getMarketplaceConnectionService = async (id, userId) => {
  const account = await getMarketplaceAccountById(id);

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  if (account.userId !== userId) {
    throw new Error("Unauthorized.");
  }

  return account.connection;
};

// ==================================================================================
// ==================== MYNTRA TOKEN & CONNECTION HELPERS ===========================
// ==================================================================================

export const getValidMyntraConnection = async (userId, marketplaceAccountId = null) => {
  const account = await prisma.marketplaceAccount.findFirst({
    where: {
      userId,
      ...(marketplaceAccountId ? { id: marketplaceAccountId } : {}),
      isActive: true,
      connectionStatus: "CONNECTED",
      marketplace: {
        marketplaceCode: "MYNTRA",
      },
    },
    include: {
      connection: true,
      marketplace: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  if (!account || !account.connection || account.connection.status !== "CONNECTED") {
    throw new Error("No connected Myntra account found for your profile.");
  }

  const conn = account.connection;
  const creds = conn.credentials && typeof conn.credentials === "object" ? conn.credentials : {};
  const meta = conn.tokenMetadata && typeof conn.tokenMetadata === "object" ? conn.tokenMetadata : {};

  const cleanGateway = (val) => {
    const s = String(val || "").replace(/\/authorization\/.*$/, "").replace(/\/+$/, "").trim();
    if (!s || s.includes("<") || s.includes(">")) return "";
    return /^https?:\/\/.+/i.test(s) ? s : "";
  };

  const gateway =
    cleanGateway(process.env.MYNTRA_AUTH_URL) ||
    cleanGateway(meta.gateway) ||
    cleanGateway(creds.gateway) ||
    "http://pretrtest-neo.myntapi.com";

  const accessToken = meta.accessToken || meta.myntra_Access_token || "";
  const refreshToken = meta.refreshToken || meta.myntra_Refresh_token || conn.encryptedRefreshToken || "";
  const merchantId = creds.merchantId || account.sellerCode || "";
  const mockingPartnerName =
    creds.mockingPartnerName || process.env.MYNTRA_MOCKING_PARTNER_NAME || "";

  if (!accessToken) {
    throw new Error("Myntra access token is missing. Please reconnect your Myntra account.");
  }

  return {
    account,
    connection: conn,
    gateway,
    accessToken,
    refreshToken,
    merchantId,
    mockingPartnerName,
  };
};

export const refreshMyntraToken = async (connectionContext) => {
  const { connection, gateway, refreshToken, merchantId } = connectionContext;
  if (!merchantId) {
    throw new Error("Cannot refresh Myntra token: missing merchant_id.");
  }

  let newAccessToken = "";
  let newRefreshToken = refreshToken || "";

  if (refreshToken) {
    const res = await fetch(`${gateway}/authorization/refresh_token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        refresh_token: refreshToken,
        "User-Agent": "PostmanRuntime/7.39.0",
      },
      body: JSON.stringify({ merchant_id: merchantId }),
    });
    newAccessToken = res.headers.get("access_token") || "";
    newRefreshToken = res.headers.get("refresh_token") || newRefreshToken;
  }

  // Fallback to generate_token using saved secretKey if refresh_token failed/expired
  if (!newAccessToken) {
    const creds =
      connection.credentials && typeof connection.credentials === "object"
        ? connection.credentials
        : {};
    const secretKey = decryptMyntraSecret(creds.secretKey);
    if (!secretKey) {
      throw new Error(`Myntra token refresh failed on ${gateway}. Please reconnect Myntra in Profile.`);
    }

    const genRes = await fetch(`${gateway}/authorization/generate_token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        secret_key: secretKey,
        "User-Agent": "PostmanRuntime/7.39.0",
      },
      body: JSON.stringify({ merchant_id: merchantId }),
    });
    newAccessToken = genRes.headers.get("access_token") || "";
    newRefreshToken = genRes.headers.get("refresh_token") || newRefreshToken;

    if (!genRes.ok || !newAccessToken) {
      const errText = await genRes.text().catch(() => "");
      throw new Error(
        `Myntra token refresh & generate_token failed (${genRes.status}) on ${gateway}${errText ? `: ${errText.slice(0, 150)}` : ""}`
      );
    }
  }

  const oldMeta =
    connection.tokenMetadata && typeof connection.tokenMetadata === "object"
      ? connection.tokenMetadata
      : {};

  await prisma.marketplaceConnection.update({
    where: { id: connection.id },
    data: {
      encryptedRefreshToken: newRefreshToken,
      tokenMetadata: {
        ...oldMeta,
        gateway,
        accessToken: newAccessToken,
        myntra_Access_token: newAccessToken,
        refreshToken: newRefreshToken,
        myntra_Refresh_token: newRefreshToken,
        refreshedAt: new Date().toISOString(),
      },
      lastError: null,
    },
  });

  return newAccessToken;
};
