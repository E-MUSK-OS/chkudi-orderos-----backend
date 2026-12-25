import prisma from "../config/prisma.js";
import { MARKETPLACE_IDS } from "../modules/amazon/common/constants.js";
import { executeSpApiRequest } from "../modules/amazon/client/spApiClient.js";
import {
  pushMyntraInventoryBestEffort,
  resolveMyntraSku,
} from "../utils/myntraInventorySync.js";

function parseMarketplaceTokens(marketplace) {
  return String(marketplace || "")
    .trim()
    .toUpperCase()
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function isMarketplaceEnabledFor(marketplace, target) {
  const tokens = parseMarketplaceTokens(marketplace);
  if (tokens.length === 0) return false;
  const want = String(target || "").trim().toUpperCase();
  return tokens.some(
    (t) =>
      t === want ||
      t === "ALL" ||
      t === "ALL MARKETPLACE" ||
      t === "ALL MARKETPLACES",
  );
}

async function findDefaultWarehouseId(userId) {
  if (!userId) return null;
  const defaultWh = await prisma.warehouse.findFirst({
    where: { userId, isActive: true, isDefault: true },
    select: { id: true },
  });
  if (defaultWh) return defaultWh.id;

  const wh1 = await prisma.warehouse.findFirst({
    where: { userId, isActive: true, warehouseCode: { equals: "WH1", mode: "insensitive" } },
    select: { id: true },
  });
  if (wh1) return wh1.id;

  const first = await prisma.warehouse.findFirst({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return first?.id || null;
}

async function resolveVariantForOrderLine(userId, { sku, asin, fsn }) {
  const cleanSku = String(sku || "").trim();
  const cleanAsin = String(asin || "").trim();
  const cleanFsn = String(fsn || "").trim();

  const orConditions = [];
  if (cleanSku) {
    orConditions.push(
      { variantSku: { equals: cleanSku, mode: "insensitive" } },
      { myntraSku: { equals: cleanSku, mode: "insensitive" } },
      { product: { sku: { equals: cleanSku, mode: "insensitive" } } },
      { product: { masterSku: { equals: cleanSku, mode: "insensitive" } } },
      { product: { myntraSku: { equals: cleanSku, mode: "insensitive" } } },
    );
  }
  if (cleanAsin) {
    orConditions.push(
      { asin: { equals: cleanAsin, mode: "insensitive" } },
      { product: { asin: { equals: cleanAsin, mode: "insensitive" } } },
    );
  }
  if (cleanFsn) {
    orConditions.push(
      { fsnCode: { equals: cleanFsn, mode: "insensitive" } },
      { product: { fsnCode: { equals: cleanFsn, mode: "insensitive" } } },
    );
  }

  if (orConditions.length === 0) return null;

  return prisma.productVariant.findFirst({
    where: {
      isActive: true,
      product: { userId, isActive: true },
      OR: orConditions,
    },
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          masterSku: true,
          myntraSku: true,
          asin: true,
          fsnCode: true,
          marketplace: true,
        },
      },
    },
  });
}

async function pushAmazonSellerStockBestEffort(userId, entries) {
  if (!userId || !Array.isArray(entries) || entries.length === 0) return;
  try {
    const sellerAccount = await prisma.marketplaceAccount.findFirst({
      where: {
        userId,
        isActive: true,
        connectionStatus: "CONNECTED",
        marketplace: {
          isActive: true,
          marketplaceCode: { in: ["AMAZON", "AMAZON_SELLER", "AMAZON_IN"] },
        },
        connection: { userId, status: "CONNECTED" },
      },
      select: { id: true, amazonSellerId: true },
    });
    if (!sellerAccount?.id || !sellerAccount?.amazonSellerId) return;

    for (const entry of entries) {
      const sellerSku = String(entry.sku || "").trim();
      if (!sellerSku) continue;
      try {
        await executeSpApiRequest({
          marketplaceAccountId: sellerAccount.id,
          method: "PATCH",
          path: `/listings/2021-08-01/items/${encodeURIComponent(sellerAccount.amazonSellerId)}/${encodeURIComponent(sellerSku)}`,
          params: { marketplaceIds: MARKETPLACE_IDS.IN.id },
          data: {
            productType: "PRODUCT",
            patches: [
              {
                op: "replace",
                path: "/attributes/fulfillment_availability",
                value: [
                  {
                    fulfillment_channel_code: "DEFAULT",
                    quantity: Math.max(0, Math.floor(Number(entry.quantity) || 0)),
                  },
                ],
              },
            ],
          },
        });
      } catch (err) {
        console.warn(`[Omnichannel] Amazon Seller stock push failed for ${sellerSku}:`, err?.message);
      }
    }
  } catch (err) {
    console.warn("[Omnichannel] Amazon Seller lookup failed:", err?.message);
  }
}

/**
 * Pushes updated stock to all enabled marketplaces for the given inventory items.
 * Never throws so order sync / inventory updates are never blocked.
 */
export async function pushStockToAllMarketplaces(userId, inventoryRecords = []) {
  if (!userId || !Array.isArray(inventoryRecords) || inventoryRecords.length === 0) return;

  const myntraEntries = [];
  const amazonEntries = [];

  for (const inv of inventoryRecords) {
    const variant = inv.productVariant;
    const product = variant?.product;
    const marketplace = product?.marketplace;
    const qty = Math.max(0, Math.floor(Number(inv.availableStock) || 0));

    if (isMarketplaceEnabledFor(marketplace, "MYNTRA")) {
      const myntraSku = resolveMyntraSku(variant, product);
      if (myntraSku) {
        myntraEntries.push({
          skuCode: myntraSku,
          count: qty,
          warehouseCode: inv.warehouse?.warehouseCode || "WH1",
        });
      }
    }

    if (isMarketplaceEnabledFor(marketplace, "AMAZON")) {
      const amazonSku = variant?.variantSku || product?.sku || product?.masterSku;
      if (amazonSku) {
        amazonEntries.push({ sku: amazonSku, quantity: qty });
      }
    }
  }

  if (myntraEntries.length > 0) {
    await pushMyntraInventoryBestEffort(userId, myntraEntries);
  }
  if (amazonEntries.length > 0) {
    await pushAmazonSellerStockBestEffort(userId, amazonEntries);
  }
}

/**
 * Deducts (or restores) stock in the user's default warehouse when an order arrives
 * (or is cancelled) on any marketplace, then syncs the new stock to all enabled marketplaces.
 */
export async function syncOrderStockFromDefaultWarehouse({
  userId,
  items = [],
  mode = "DEDUCT",
}) {
  if (!userId || !Array.isArray(items) || items.length === 0) return;
  try {
    const defaultWarehouseId = await findDefaultWarehouseId(userId);
    const updatedRecords = [];

    for (const item of items) {
      const qty = Math.max(0, Math.floor(Number(item?.quantity) || 0));
      if (qty <= 0) continue;

      const variant = await resolveVariantForOrderLine(userId, {
        sku: item?.sku,
        asin: item?.asin,
        fsn: item?.fsn,
      });
      if (!variant) continue;

      let inv = defaultWarehouseId
        ? await prisma.productInventory.findUnique({
            where: {
              productVariantId_warehouseId: {
                productVariantId: variant.id,
                warehouseId: defaultWarehouseId,
              },
            },
            include: {
              warehouse: { select: { id: true, warehouseCode: true } },
            },
          })
        : null;

      if (!inv) {
        inv = await prisma.productInventory.findFirst({
          where: { productVariantId: variant.id },
          orderBy: { availableStock: "desc" },
          include: {
            warehouse: { select: { id: true, warehouseCode: true } },
          },
        });
      }
      if (!inv) continue;

      const nextStock =
        mode === "RESTORE"
          ? inv.availableStock + qty
          : Math.max(0, inv.availableStock - qty);

      if (nextStock === inv.availableStock) continue;

      const updated = await prisma.productInventory.update({
        where: { id: inv.id },
        data: { availableStock: nextStock },
        include: {
          warehouse: { select: { id: true, warehouseCode: true } },
        },
      });

      updatedRecords.push({
        ...updated,
        productVariant: variant,
      });
    }

    if (updatedRecords.length > 0) {
      await pushStockToAllMarketplaces(userId, updatedRecords);
    }
  } catch (err) {
    console.warn("[Omnichannel] Failed to sync order stock from default warehouse:", err?.message);
  }
}
