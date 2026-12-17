import axios from "axios";
import { MARKETPLACE_IDS, SP_API_REGIONS } from "../src/modules/amazon/common/constants.js";
import { decryptToken, encryptToken, getEncryptionKey } from "../src/modules/amazon/common/crypto.js";
import { assertApproved } from "../src/modules/amazon/auth/privatePolicy.js";
import { saveParticipations } from "../src/modules/amazon/auth/amazonAuth.service.js";
import { exchangeRefreshToken } from "../src/modules/amazon/client/spApiClient.js";

const india = MARKETPLACE_IDS.IN.id;

export async function audit(db) {
  const rows = await db.marketplaceConnection.findMany({
    where: { marketplaceAccount: { marketplace: { marketplaceCode: { in: ["AMAZON", "AMAZON_VENDOR"] } } } },
    select: { encryptedRefreshToken: true, credentials: true, tokenMetadata: true, status: true },
  });
  const counts = { connections: rows.length, readable: 0, unreadable: 0, legacy: 0, missing: 0 };
  for (const row of rows) {
    if ([row.credentials, row.tokenMetadata].some(obj =>
      Object.keys(obj || {}).some(k => /(?:refresh|access)_?token|secret/i.test(k)))) counts.legacy++;
    if (!row.encryptedRefreshToken) {
      if (row.status === "CONNECTED") counts.missing++;
      continue;
    }
    try {
      if (!decryptToken(row.encryptedRefreshToken)) throw new Error();
      counts.readable++;
    } catch { counts.unreadable++; }
  }
  return counts;
}

export const targetErrors = Object.freeze({
  duplicate: "Multiple Amazon accounts match this seller. Review duplicates before import.",
  owner: "Workspace mismatch. Verify the approved user ID against the marketplace account owner.",
  inactive: "The Amazon marketplace account is inactive.",
  seller: "The stored Amazon seller ID conflicts with the seller code. Verify both identifiers.",
  casing: "Seller ID case mismatch. Use the exact uppercase Merchant Token.",
  connection: "Existing connection has a different owner, environment, region, marketplace or provider.",
});

export async function target(db, { userId, sellerId, accountId }, inspect = false) {
  assertApproved(userId, sellerId);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(accountId || "")) throw new Error("Invalid account.");
  const user = await db.user.findFirst({
    where: { id: userId, isActive: true, isLocked: false, isVerified: true }, select: { id: true },
  });
  const marketplace = await db.marketplace.findUnique({ where: { marketplaceCode: "AMAZON" } });
  if (!user) throw new Error("Check user ID, activation, verification and lock status.");
  if (!marketplace?.isActive) throw new Error("AMAZON marketplace missing or inactive.");
  const matches = await db.marketplaceAccount.findMany({
    where: { marketplaceId: marketplace.id, OR: [
      { amazonSellerId: { equals: sellerId, mode: "insensitive" } },
      { sellerCode: { equals: sellerId, mode: "insensitive" } },
    ] },
    select: { id: true, userId: true, sellerCode: true, amazonSellerId: true, isActive: true,
      connectionStatus: true, updatedAt: true, connection: { select: {
        id: true, userId: true, environment: true, marketplaceRegion: true, defaultMarketplaceId: true,
        credentials: true, status: true, updatedAt: true, encryptedRefreshToken: !inspect,
      } } },
    take: 2,
  });
  if (accountId === "new" && !matches.length) return { marketplaceId: marketplace.id };
  const [account] = matches;
  const c = account?.connection;
  if (matches.length > 1) throw new Error(targetErrors.duplicate);
  if (!account || (!inspect && account.id !== accountId)) {
    throw new Error("Ambiguous or ineligible Amazon account.");
  }
  if (account.userId !== userId) throw new Error(targetErrors.owner);
  if (!account.isActive) throw new Error(targetErrors.inactive);
  const storedSeller = account.amazonSellerId || account.sellerCode;
  if (storedSeller !== sellerId) {
    throw new Error(storedSeller.toUpperCase() === sellerId ? targetErrors.casing : targetErrors.seller);
  }
  if (c && ((c.userId != null && c.userId !== userId) || c.environment !== "PRODUCTION" ||
        ![null, "EU", "eu-west-1"].includes(c.marketplaceRegion) ||
        (c.defaultMarketplaceId && c.defaultMarketplaceId !== india) ||
        c.credentials?.merchantId || c.credentials?.tenantKey)) {
    throw new Error(targetErrors.connection);
  }
  return { account, marketplaceId: marketplace.id };
}

async function configuredSeller(db) {
  const bindings = (process.env.AMAZON_PRIVATE_SELLERS || "").split(",");
  if (bindings.length !== 1 || bindings[0].split(":").length !== 2) {
    throw new Error("Check requires exactly one approved user:seller pair.");
  }
  const [userId, sellerId] = bindings[0].trim().split(":");
  const { account } = await target(db, { userId, sellerId, accountId: "new" }, true);
  return { userId, sellerId, account };
}

export async function checkSetup(db, report) {
  const { account } = await configuredSeller(db);
  if (account) {
    report(account.connection?.status === "CONNECTED" ? "Existing connection. Run test." : "Use existing account ID for import.");
  } else {
    report("No matching seller. Confirm seller ID before using new.");
  }
}

async function read(accessToken, path, params) {
  const { data } = await axios.get(SP_API_REGIONS.EU.endpoint + path, {
    headers: { "x-amz-access-token": accessToken, "User-Agent": "NetuOrderOS/1.0 (Language=JavaScript)" },
    params, timeout: 20000, maxRedirects: 0,
  });
  return data;
}

export async function probe(refreshToken, sellerId, full, report, get = read, exchange = exchangeRefreshToken) {
  const { accessToken } = await exchange(refreshToken);
  report("LWA passed");
  const { payload } = await get(accessToken, "/sellers/v1/marketplaceParticipations");
  if (!Array.isArray(payload) || !payload.length) throw new Error("Participation unavailable.");
  report("Participation passed");
  if (!payload.some(p => p.marketplace?.id === india && p.participation?.isParticipating === true)) {
    throw new Error("India participation unavailable.");
  }
  report("India passed");
  // Participation is not seller-specific proof. Require a seller-scoped authorized read too.
  const marketplaceIds = india;
  const listings = await get(accessToken, "/listings/2021-08-01/items/" + sellerId,
    { marketplaceIds, pageSize: 1, includedData: "summaries" });
  if (!Array.isArray(listings?.items)) throw new Error("Listings unavailable.");
  report("Seller listings passed");
  if (full) {
    const since = new Date(Date.now() - 86400000).toISOString();
    let failed = false;
    for (const [name, path, params, extract] of [
      ["Orders v0", "/orders/v0/orders", { MarketplaceIds: india, CreatedAfter: since, MaxResultsPerPage: 1 }, r => r.payload?.Orders],
      ["Orders 2026", "/orders/2026-01-01/orders", { marketplaceIds, createdAfter: since, maxResultsPerPage: 1,
        includedData: "FULFILLMENT,PROCEEDS" }, r => r.orders],
      ["FBA inventory", "/fba/inventory/v1/summaries", { marketplaceIds, granularityType: "Marketplace", granularityId: india,
        details: false }, r => r.payload?.inventorySummaries],
    ]) {
      try {
        if (!Array.isArray(extract(await get(accessToken, path, params)))) throw new Error();
        report(name + " passed");
      } catch (error) {
        failed = true;
        const status = error.response?.status;
        report(name + " failed" + (Number.isInteger(status) ? " HTTP " + status : ""));
      }
    }
    if (failed) throw new Error("Read checks failed.");
  }
  return payload;
}

// Maintenance only. The running environment still contains the old key.
async function rotateKey(db, prompt, report) {
  const next = await prompt("New encryption key (64 random hex characters)");
  if (!/^[a-fA-F0-9]{64}$/.test(next) || next === process.env.AMAZON_TOKEN_ENCRYPTION_KEY ||
      next !== await prompt("Confirm new encryption key")) throw new Error("Invalid replacement key.");
  getEncryptionKey(next);
  const count = await db.$transaction(async tx => {
    const counts = await audit(tx);
    if (counts.legacy || counts.missing || counts.unreadable) throw new Error("Audit failed.");
    const rows = await tx.marketplaceConnection.findMany({
      where: { marketplaceAccount: { marketplace: { marketplaceCode: { in: ["AMAZON", "AMAZON_VENDOR"] } } }, encryptedRefreshToken: { not: null } },
      select: { id: true, updatedAt: true, encryptedRefreshToken: true },
    });
    if (rows.length !== counts.readable) throw new Error("Unexpected token count.");
    for (const row of rows) {
      const token = decryptToken(row.encryptedRefreshToken);
      const encryptedRefreshToken = encryptToken(token, next);
      const saved = await tx.marketplaceConnection.update({
        where: { id: row.id, updatedAt: row.updatedAt },
        data: { encryptedRefreshToken }, select: { encryptedRefreshToken: true },
      });
      if (decryptToken(saved.encryptedRefreshToken, next) !== token) throw new Error("Verification failed.");
    }
    return rows.length;
  }, { isolationLevel: "Serializable", timeout: 60000 });
  report("Re-encrypted Amazon tokens " + count + ". Activate the new key and repeat audit before restart.");
}

export async function run(db, mode, ids, prompt, report, verify = probe) {
  getEncryptionKey();
  const initialImport = mode === "import-existing";
  if (initialImport || mode === "test-existing") {
    const { userId, sellerId, account } = await configuredSeller(db);
    if (!account || account.id === "new") throw new Error("No matching existing seller account.");
    ids = { userId, sellerId, accountId: account.id };
    mode = initialImport ? "import" : "test";
  }
  if (["audit", "import", "rotate-key", "check"].includes(mode)) {
    const counts = await audit(db);
    if (mode === "audit") {
      counts.webstoresWithLegacySecrets = await db.webstore.count({ where: {
        OR: ["spapiOauthCode", "spClientSecret", "spAwsSecretKey", "refreshToken", "accessToken", "mwsAuthToken"]
          .map(field => ({ [field]: { not: null } })),
      } });
    }
    report(JSON.stringify(counts));
    if (counts.unreadable || counts.legacy || counts.missing) throw new Error("Audit failed.");
    if (mode === "audit") return;
    if (mode === "rotate-key") return rotateKey(db, prompt, report);
    if (mode === "check") return checkSetup(db, report);
  }
  if (!["test", "import"].includes(mode) || !process.env.AMAZON_LWA_CLIENT_ID?.trim() ||
      !process.env.AMAZON_LWA_CLIENT_SECRET?.trim()) throw new Error("Invalid configuration.");
  const { userId, sellerId } = ids;
  const before = await target(db, ids);
  const old = before.account?.connection;
  if (initialImport && old) throw new Error("Connection already exists. Use test-existing or review before reauthorization.");
  if (mode === "test") {
    if (old?.status !== "CONNECTED" || before.account.connectionStatus !== "CONNECTED" ||
        !old.encryptedRefreshToken) throw new Error("No active connection.");
    let token;
    try {
      token = decryptToken(old.encryptedRefreshToken);
    } catch {
      report("Cannot decrypt Amazon credentials. Verify AMAZON_TOKEN_ENCRYPTION_KEY on this host.");
      throw new Error("Unreadable Amazon token.");
    }
    await verify(token, sellerId, true, report);
    return;
  }
  const token = await prompt();
  if (!/^[!-~]{20,8192}$/.test(token)) throw new Error("Invalid refresh token.");
  const participations = await verify(token, sellerId, false, report);
  const encryptedRefreshToken = encryptToken(token);
  const savedId = await db.$transaction(async tx => {
    const { account, marketplaceId } = await target(tx, ids);
    if (marketplaceId !== before.marketplaceId || old?.id !== account?.connection?.id ||
        old?.updatedAt.getTime() !== account?.connection?.updatedAt.getTime() ||
        before.account?.updatedAt.getTime() !== account?.updatedAt.getTime()) throw new Error("Target changed.");
    const fields = { amazonSellerId: sellerId, connectionStatus: "CONNECTED" };
    const saved = account
      ? await tx.marketplaceAccount.update({ where: { id: account.id, userId, marketplaceId }, data: fields })
      : await tx.marketplaceAccount.create({ data: { ...fields, userId, marketplaceId,
          sellerCode: sellerId, sellerName: "Amazon India (" + sellerId + ")" } });
    const marketplaceAccountId = saved.id;
    const now = new Date();
    const data = { userId, encryptedRefreshToken, credentials: {}, tokenMetadata: { source: "SELF_AUTHORIZATION" },
      environment: "PRODUCTION", marketplaceRegion: "EU", defaultMarketplaceId: india,
      status: "CONNECTED", authorizedAt: now, lastConnectedAt: now, lastError: null };
    if (old) await tx.marketplaceConnection.update({ where: { id: old.id, marketplaceAccountId }, data });
    else await tx.marketplaceConnection.create({ data: { ...data, marketplaceAccountId } });
    await saveParticipations(tx, marketplaceAccountId, participations, india);
    await tx.amazonSyncLog.create({ data: { userId, marketplaceAccountId, syncType: "AUTH_CONNECT",
      status: "SUCCESS", triggeredBy: "MANUAL", completedAt: now, itemsProcessed: 1,
      itemsCreated: old ? 0 : 1, itemsUpdated: old ? 1 : 0,
      details: { source: "SELF_AUTHORIZATION", marketplaceId: india, region: "EU" } } });
    return marketplaceAccountId;
  }, { isolationLevel: "Serializable", timeout: 30000 });
  report("Connected account " + savedId);
}
