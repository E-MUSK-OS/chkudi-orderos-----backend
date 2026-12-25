import prisma from "../config/prisma.js";
import { getValidMyntraConnection } from "../services/marketplaceAccount.service.js";
import {
  updateMyntraInventoryService,
  upsertMyntraSkusService,
  upsertMyntraWarehouseSkusService,
} from "../services/myntraOrder.service.js";

export const isMyntraMarketplaceEnabled = (marketplace) => {
  const raw = String(marketplace || "").trim().toUpperCase();
  if (!raw) return false;
  const tokens = raw.split(",").map((t) => t.trim()).filter(Boolean);
  return tokens.some(
    (t) =>
      t === "MYNTRA" ||
      t === "ALL" ||
      t === "ALL MARKETPLACE" ||
      t === "ALL MARKETPLACES"
  );
};

export const resolveMyntraSku = (variant, product) => {
  if (!isMyntraMarketplaceEnabled(product?.marketplace)) return "";
  return String(
    variant?.myntraSku ||
      product?.myntraSku ||
      variant?.variantSku ||
      product?.sku ||
      product?.masterSku ||
      ""
  ).trim();
};

export const resolveMyntraSkuPrice = (product) => {
  const raw =
    product?.retailRate ??
    product?.mrp ??
    product?.dealerRate ??
    product?.productCost ??
    0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

export const pushMyntraInventoryBestEffort = async (
  userId,
  entries,
  { isAsync = false } = {}
) => {
  if (!userId || !Array.isArray(entries) || entries.length === 0) return;
  const cleanEntries = entries
    .map((e) => ({
      sku: String(e?.sku ?? e?.skuCode ?? "").trim(),
      store_code: String(e?.store_code ?? e?.warehouseId ?? "WH1").trim() || "WH1",
      quantity: Math.max(0, Number(e?.quantity ?? e?.count ?? 0)),
      processingSla: Number(e?.processingSla ?? (isAsync ? 5 : 3)),
    }))
    .filter((e) => Boolean(e.sku));

  if (cleanEntries.length === 0) return;

  try {
    await updateMyntraInventoryService(userId, {
      entries: cleanEntries,
      isAsync,
    });
  } catch (err) {
    console.warn("[Myntra Inventory Auto-Sync]", err?.message || err);
  }
};

/**
 * Syncs Myntra SKU catalog (PUT /sku), Warehouse SKU mapping (PUT /warehouse),
 * and stock quantity (PUT /partner/v4/inventory/update or /async/update)
 * strictly using real Myntra Partner APIs when a Myntra account is connected.
 */
export const syncMyntraCatalogAndWarehouseForUser = async (
  userId,
  { warehouseIds = [], variantIds = [], entries = [], isAsync = false } = {}
) => {
  if (!userId) return;

  try {
    await getValidMyntraConnection(userId);
  } catch {
    return;
  }

  try {
    const targetWarehouseIds = new Set(
      (Array.isArray(warehouseIds) ? warehouseIds : []).filter(Boolean)
    );
    const targetVariantIds = new Set(
      (Array.isArray(variantIds) ? variantIds : []).filter(Boolean)
    );

    const cleanEntries = (Array.isArray(entries) ? entries : [])
      .map((e) => ({
        sku: String(e?.sku ?? e?.skuCode ?? "").trim(),
        store_code: String(e?.store_code ?? e?.warehouseId ?? "WH1").trim() || "WH1",
        quantity: Math.max(0, Number(e?.quantity ?? e?.count ?? 0)),
        processingSla: Number(e?.processingSla ?? (isAsync ? 5 : 3)),
      }))
      .filter((e) => Boolean(e.sku));

    if (targetWarehouseIds.size === 0 && cleanEntries.length > 0) {
      const storeCodes = Array.from(
        new Set(cleanEntries.map((e) => e.store_code).filter(Boolean))
      );
      if (storeCodes.length > 0) {
        const matchedWarehouses = await prisma.warehouse.findMany({
          where: { userId, warehouseCode: { in: storeCodes } },
          select: { id: true },
        });
        matchedWarehouses.forEach((w) => targetWarehouseIds.add(w.id));
      }
    }

    const skuPriceMap = new Map();

    if (targetVariantIds.size > 0) {
      const variants = await prisma.productVariant.findMany({
        where: { id: { in: Array.from(targetVariantIds) }, product: { userId } },
        select: {
          variantSku: true,
          myntraSku: true,
          product: {
            select: {
              sku: true,
              masterSku: true,
              myntraSku: true,
              marketplace: true,
              retailRate: true,
              mrp: true,
              dealerRate: true,
              productCost: true,
            },
          },
        },
      });

      for (const v of variants) {
        const sku = resolveMyntraSku(v, v.product);
        if (sku && !skuPriceMap.has(sku)) {
          skuPriceMap.set(sku, resolveMyntraSkuPrice(v.product));
        }
      }
    }

    const warehousesPayload = [];
    const derivedEntries = [];

    if (targetWarehouseIds.size > 0) {
      const warehouses = await prisma.warehouse.findMany({
        where: { id: { in: Array.from(targetWarehouseIds) }, userId },
        select: { id: true, warehouseCode: true },
      });

      for (const wh of warehouses) {
        const storeCode = String(wh.warehouseCode || "WH1").trim() || "WH1";
        const invRows = await prisma.productInventory.findMany({
          where: { userId, warehouseId: wh.id },
          select: {
            availableStock: true,
            productVariantId: true,
            productVariant: {
              select: {
                id: true,
                variantSku: true,
                myntraSku: true,
                product: {
                  select: {
                    sku: true,
                    masterSku: true,
                    myntraSku: true,
                    marketplace: true,
                    retailRate: true,
                    mrp: true,
                    dealerRate: true,
                    productCost: true,
                  },
                },
              },
            },
          },
        });

        const whSkuSet = new Set();
        for (const inv of invRows) {
          const sku = resolveMyntraSku(inv.productVariant, inv.productVariant?.product);
          if (!sku) continue;
          whSkuSet.add(sku);
          if (!skuPriceMap.has(sku)) {
            skuPriceMap.set(sku, resolveMyntraSkuPrice(inv.productVariant?.product));
          }
          if (cleanEntries.length === 0) {
            derivedEntries.push({
              sku,
              store_code: storeCode,
              quantity: Math.max(0, Number(inv.availableStock) || 0),
              processingSla: isAsync ? 5 : 3,
            });
          }
        }

        if (whSkuSet.size > 0) {
          warehousesPayload.push({
            warehouseName: storeCode,
            skus: Array.from(whSkuSet),
          });
        }
      }
    }

    // Step 1: Upsert SKUs (PUT /sku)
    if (skuPriceMap.size > 0) {
      const skusPayload = Array.from(skuPriceMap.entries()).map(([sku, price]) => ({
        sku,
        price,
      }));
      try {
        await upsertMyntraSkusService(userId, { skus: skusPayload });
      } catch (skuErr) {
        console.warn("[Myntra SKU Auto-Sync]", skuErr?.message || skuErr);
      }
    }

    // Step 2: Upsert Warehouse SKU mappings (PUT /warehouse)
    if (warehousesPayload.length > 0) {
      try {
        await upsertMyntraWarehouseSkusService(userId, {
          warehouses: warehousesPayload,
        });
      } catch (whErr) {
        console.warn("[Myntra Warehouse Auto-Sync]", whErr?.message || whErr);
      }
    }

    // Step 3: Push Inventory (PUT /partner/v4/inventory/update or /async/update)
    const finalEntries = cleanEntries.length > 0 ? cleanEntries : derivedEntries;
    if (finalEntries.length > 0) {
      try {
        await updateMyntraInventoryService(userId, {
          entries: finalEntries,
          isAsync,
        });
      } catch (invErr) {
        console.warn("[Myntra Inventory Auto-Sync]", invErr?.message || invErr);
      }
    }
  } catch (err) {
    console.warn("[Myntra Catalog/Warehouse Auto-Sync]", err?.message || err);
  }
};
