import prisma from "../../../config/prisma.js";
import { MARKETPLACE_IDS } from "../common/constants.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { exchangeRefreshToken, executeSpApiRequest } from "../client/spApiClient.js";
import { amazonRead } from "./vendorOrders.js";
import { key } from "./vendorPo.js";

const CATALOG_BATCH_SIZE = 20;
const CATALOG_PATH = "/catalog/2022-04-01/items";
const DEFAULT_MARKETPLACE_ID = MARKETPLACE_IDS.IN.id;
const BATCH_DELAY_MS = 550; // SP-API searchCatalogItems limit: 2 req/sec (burst 2)
const MAX_RETRIES = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRateLimitRetry(fn, label) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const status = err?.response?.status ?? err?.status;
      if ((status === 429 || status === 503) && attempt < MAX_RETRIES) {
        const retryAfterSec = Number(err?.response?.headers?.["retry-after"]);
        const waitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : 1200 * (attempt + 1);
        await sleep(waitMs);
        continue;
      }
      if (status !== 401 && status !== 403) {
        console.warn(`[vendorCatalog] ${label} failed:`, err?.message);
      }
      throw err;
    }
  }
}

async function findConnectedSellerAccountId(userId) {
  if (!userId) return null;
  const seller = await prisma.marketplaceAccount.findFirst({
    where: {
      userId,
      isActive: true,
      connectionStatus: "CONNECTED",
      marketplace: {
        isActive: true,
        marketplaceCode: { in: ["AMAZON", "AMAZON_SELLER", "AMAZON_IN"] },
      },
      connection: {
        userId,
        status: "CONNECTED",
      },
    },
    select: { id: true },
  });
  return seller?.id || null;
}

async function getVendorAccessToken(userId, accountId) {
  if (!userId || !accountId) return null;
  try {
    const account = await prisma.marketplaceAccount.findFirst({
      where: {
        id: accountId,
        userId,
        isActive: true,
        connectionStatus: "CONNECTED",
        marketplace: { marketplaceCode: "AMAZON_VENDOR", isActive: true },
        connection: { userId, status: "CONNECTED", environment: "PRODUCTION" },
      },
      include: { connection: true },
    });
    if (!account?.connection) return null;
    const config = publicConfig("VENDOR");
    const { accessToken } = await exchangeRefreshToken(
      readPublicToken(config, account, account.connection),
      config,
    );
    return accessToken;
  } catch {
    return null;
  }
}

function collectCatalogItems(response, titlesByAsin) {
  const items = Array.isArray(response?.items) ? response.items : [];
  for (const item of items) {
    const asin = key(item?.asin);
    const itemName = String(item?.summaries?.[0]?.itemName ?? "").trim();
    if (asin && itemName && !titlesByAsin.has(asin)) {
      titlesByAsin.set(asin, itemName);
    }
  }
}

/**
 * Batch-fetches Amazon Catalog full product titles (summary.itemName) for up to 20 ASINs per call.
 * Never throws so PO sync and export are never blocked if Catalog API is unavailable.
 */
export async function fetchAmazonCatalogTitles({
  accessToken = null,
  userId = null,
  accountId = null,
  asins = [],
  marketplaceId = DEFAULT_MARKETPLACE_ID,
} = {}) {
  const titlesByAsin = new Map();
  const uniqueAsins = [...new Set(asins.map((a) => key(a)).filter(Boolean))];
  if (uniqueAsins.length === 0) return titlesByAsin;

  let vendorToken = accessToken || (await getVendorAccessToken(userId, accountId));
  let sellerAccountId = null;
  let vendorForbidden = false;

  for (let i = 0; i < uniqueAsins.length; i += CATALOG_BATCH_SIZE) {
    if (i > 0) await sleep(BATCH_DELAY_MS);
    const chunk = uniqueAsins.slice(i, i + CATALOG_BATCH_SIZE);
    const baseParams = {
      marketplaceIds: marketplaceId,
      identifiers: chunk.join(","),
      identifiersType: "ASIN",
      includedData: "summaries",
      pageSize: CATALOG_BATCH_SIZE,
    };

    if (vendorToken && !vendorForbidden) {
      try {
        let nextToken = null;
        do {
          const params = nextToken ? { ...baseParams, pageToken: nextToken } : baseParams;
          const res = await withRateLimitRetry(
            () => amazonRead(vendorToken, CATALOG_PATH, params),
            "Vendor catalog lookup",
          );
          collectCatalogItems(res, titlesByAsin);
          nextToken = res?.pagination?.nextToken || null;
          if (nextToken) await sleep(BATCH_DELAY_MS);
        } while (nextToken);
        continue;
      } catch (err) {
        const status = err?.response?.status ?? err?.status;
        if (status === 401 || status === 403) {
          vendorForbidden = true;
        } else {
          continue;
        }
      }
    }

    if (sellerAccountId === null) {
      sellerAccountId = (await findConnectedSellerAccountId(userId)) || "";
    }
    if (sellerAccountId) {
      try {
        let nextToken = null;
        do {
          const params = nextToken ? { ...baseParams, pageToken: nextToken } : baseParams;
          const res = await withRateLimitRetry(
            () =>
              executeSpApiRequest({
                marketplaceAccountId: sellerAccountId,
                method: "GET",
                path: CATALOG_PATH,
                params,
              }),
            "Seller catalog lookup",
          );
          collectCatalogItems(res, titlesByAsin);
          nextToken = res?.pagination?.nextToken || null;
          if (nextToken) await sleep(BATCH_DELAY_MS);
        } while (nextToken);
      } catch {
        // Error already logged by withRateLimitRetry
      }
    }
  }

  return titlesByAsin;
}

/**
 * Collects unique ASINs across raw Amazon PO orders and fetches their full catalog titles.
 */
export async function fetchOrderCatalogTitles({ accessToken, userId, accountId, orders = [] }) {
  const asins = orders.flatMap((o) =>
    (o.orderDetails?.items ?? []).map((i) => i.amazonProductIdentifier),
  );
  return fetchAmazonCatalogTitles({ accessToken, userId, accountId, asins });
}

/**
 * Enriches an existing RequestedPO record's items with "Amazon product name" in rawData
 * for any ASINs that do not yet have it stored, and persists the update if any were added.
 */
export async function enrichRequestedPoAmazonNames(po, userId) {
  if (!po || !Array.isArray(po.items) || po.items.length === 0) return po;

  const missingAsins = [];
  for (const item of po.items) {
    const existing = item?.rawData?.["Amazon product name"];
    if (!existing && item?.asin) {
      missingAsins.push(item.asin);
    }
  }

  if (missingAsins.length === 0) return po;

  const titlesByAsin = await fetchAmazonCatalogTitles({
    userId,
    accountId: po.vendorAccountId || null,
    asins: missingAsins,
  });

  if (titlesByAsin.size === 0) return po;

  let changed = false;
  const updatedItems = po.items.map((item) => {
    const asinKey = key(item?.asin);
    const amazonName = asinKey ? titlesByAsin.get(asinKey) : "";
    if (!amazonName || item?.rawData?.["Amazon product name"] === amazonName) {
      return item;
    }
    changed = true;
    return {
      ...item,
      rawData: {
        ...(item.rawData || {}),
        "Amazon product name": amazonName,
      },
    };
  });

  if (!changed) return po;

  return prisma.requestedPO.update({
    where: { id: po.id },
    data: { items: updatedItems },
  });
}
