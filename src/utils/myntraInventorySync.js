import { updateMyntraInventoryService } from "../services/myntraOrder.service.js";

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
