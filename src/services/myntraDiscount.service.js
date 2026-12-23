import crypto from "node:crypto";
import prisma from "../config/prisma.js";
import { overrideMyntraDiscountService } from "./myntraOrder.service.js";
import {
  deleteMyntraDiscountRow,
  findMyntraDiscountById,
  listMyntraDiscountRows,
  upsertMyntraDiscountRow,
} from "../repositories/myntraDiscount.repository.js";

/**
 * Formats an ISO / Date value into Myntra's required "DD-MM-YYYY HH:mm:ss" format.
 */
function toMyntraDateTime(input, defaultTime = "00:00:00") {
  const raw = String(input || "").trim();
  if (/^\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2}$/.test(raw)) {
    const [dPart, tPart] = raw.split(/\s+/);
    const [dd, mm, yyyy] = dPart.split("-").map(Number);
    const [hh, mi, ss] = tPart.split(":").map(Number);
    return {
      str: raw,
      date: new Date(yyyy, mm - 1, dd, hh, mi, ss),
    };
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(`Invalid date value: ${raw}`);
  }
  const pad = (n) => String(n).padStart(2, "0");
  const hasTime = raw.includes("T") || raw.includes(":");
  if (!hasTime && defaultTime) {
    const [hh, mi, ss] = defaultTime.split(":").map(Number);
    dt.setHours(hh || 0, mi || 0, ss || 0, 0);
  }
  const str = `${pad(dt.getDate())}-${pad(dt.getMonth() + 1)}-${dt.getFullYear()} ${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
  return { str, date: dt };
}

function computeDiscountStatus(startDate, endDate) {
  const now = Date.now();
  const s = new Date(startDate).getTime();
  const e = new Date(endDate).getTime();
  if (Number.isFinite(e) && now > e) return "EXPIRED";
  if (Number.isFinite(s) && now < s) return "SCHEDULED";
  return "ACTIVE";
}

export async function listMyntraDiscountsService(userId) {
  const [rows, rawAccounts, imports, products] = await Promise.all([
    listMyntraDiscountRows(userId),
    prisma.marketplaceAccount.findMany({
      where: {
        userId,
        isActive: true,
        marketplace: { marketplaceCode: "MYNTRA" },
      },
      select: {
        id: true,
        displayName: true,
        sellerName: true,
        sellerCode: true,
        connection: { select: { environment: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.myntraImport.findMany({
      where: { userId },
      select: {
        id: true,
        myntraSku: true,
        sellerSku: true,
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.product.findMany({
      where: {
        userId,
        isActive: true,
        OR: [
          { marketplace: { equals: "Myntra", mode: "insensitive" } },
          { marketplace: { equals: "All", mode: "insensitive" } },
          { marketplace: null },
        ],
      },
      select: {
        id: true,
        productName: true,
        masterSku: true,
        sku: true,
        myntraSku: true,
        marketplace: true,
        variants: {
          where: { isActive: true },
          select: {
            id: true,
            variantSku: true,
            myntraSku: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const accounts = rawAccounts.map((a) => ({
    id: a.id,
    accountName: a.displayName || a.sellerName || a.sellerCode,
    merchantId: a.sellerCode,
    environment: a.connection?.environment || "PRODUCTION",
  }));

  const records = rows.map((r) => ({
    ...r,
    status: computeDiscountStatus(r.startDate, r.endDate),
  }));

  const skuMap = new Map();
  const pushSkuOption = (opt) => {
    const key = String(opt.myntraSku || opt.sellerSku || "").trim();
    if (!key) return;
    const norm = key.toLowerCase();
    if (!skuMap.has(norm)) {
      skuMap.set(norm, opt);
    }
  };

  for (const p of products) {
    const mp = p.marketplace || "All";
    const baseSku = (p.myntraSku || p.sku || p.masterSku || "").trim();
    if (baseSku) {
      pushSkuOption({
        id: `prod-${p.id}`,
        myntraSku: baseSku,
        sellerSku: p.sku || p.masterSku || "",
        productName: p.productName || null,
        marketplace: mp,
      });
    }
    for (const v of p.variants || []) {
      const vSku = (v.myntraSku || v.variantSku || "").trim();
      if (vSku) {
        pushSkuOption({
          id: `var-${v.id}`,
          myntraSku: vSku,
          sellerSku: v.variantSku || "",
          productName: p.productName || null,
          marketplace: mp,
        });
      }
    }
  }

  for (const imp of imports) {
    pushSkuOption({
      id: imp.id,
      myntraSku: imp.myntraSku || "",
      sellerSku: imp.sellerSku || "",
      productName: null,
      marketplace: "Myntra",
    });
  }

  const skus = Array.from(skuMap.values());

  return { records, accounts, skus };
}

export async function applyMyntraDiscountService(userId, payload = {}) {
  const {
    marketplaceAccountId = null,
    startDate,
    endDate,
    discountType = "FlatPercent",
    entries = [],
  } = payload;

  if (!startDate || !endDate) {
    const err = new Error("Start date and end date are required.");
    err.statusCode = 400;
    throw err;
  }

  const normalizedEntries = (Array.isArray(entries) ? entries : [])
    .map((e) => ({
      sku: String(e?.sku || "").trim(),
      discount: Number(e?.discount),
    }))
    .filter((e) => e.sku);

  if (normalizedEntries.length === 0) {
    const err = new Error("At least one SKU discount entry is required.");
    err.statusCode = 400;
    throw err;
  }

  for (const entry of normalizedEntries) {
    if (!Number.isFinite(entry.discount) || entry.discount < 0 || entry.discount > 100) {
      const err = new Error(`Invalid discount percentage for SKU ${entry.sku}. Must be between 0 and 100.`);
      err.statusCode = 400;
      throw err;
    }
  }

  const start = toMyntraDateTime(startDate, "00:00:00");
  const end = toMyntraDateTime(endDate, "23:59:59");
  if (end.date.getTime() < start.date.getTime()) {
    const err = new Error("End date must be after start date.");
    err.statusCode = 400;
    throw err;
  }

  let accountLabel = null;
  if (marketplaceAccountId) {
    const acc = await prisma.marketplaceAccount.findFirst({
      where: { id: marketplaceAccountId, userId },
      select: { displayName: true, sellerName: true, sellerCode: true },
    });
    accountLabel = acc?.displayName || acc?.sellerName || acc?.sellerCode || null;
  }

  const myntraResponse = await overrideMyntraDiscountService(userId, {
    marketplaceAccountId: marketplaceAccountId || null,
    startDate: start.str,
    endDate: end.str,
    discountType: discountType || "FlatPercent",
    discountEntries: normalizedEntries,
  });

  const computedStatus = computeDiscountStatus(start.date, end.date);
  const savedRecords = [];
  for (const entry of normalizedEntries) {
    const saved = await upsertMyntraDiscountRow({
      id: crypto.randomUUID(),
      userId,
      marketplaceAccountId: marketplaceAccountId || null,
      accountLabel,
      sku: entry.sku,
      discountType: discountType || "FlatPercent",
      discount: entry.discount,
      startDate: start.date,
      endDate: end.date,
      startDateStr: start.str,
      endDateStr: end.str,
      status: computedStatus,
      syncStatus: "SYNCED",
      syncMessage: "Synced with Myntra",
      rawResponse: myntraResponse,
    });
    if (saved) savedRecords.push(saved);
  }

  return { records: savedRecords, myntraResponse };
}

export async function resyncMyntraDiscountService(userId, id) {
  const existing = await findMyntraDiscountById(userId, id);
  if (!existing) {
    const err = new Error("Discount record not found.");
    err.statusCode = 404;
    throw err;
  }

  const myntraResponse = await overrideMyntraDiscountService(userId, {
    marketplaceAccountId: existing.marketplaceAccountId || null,
    startDate: existing.startDateStr,
    endDate: existing.endDateStr,
    discountType: existing.discountType || "FlatPercent",
    discountEntries: [{ sku: existing.sku, discount: Number(existing.discount) }],
  });

  const updated = await upsertMyntraDiscountRow({
    ...existing,
    status: computeDiscountStatus(existing.startDate, existing.endDate),
    syncStatus: "SYNCED",
    syncMessage: "Re-synced with Myntra",
    rawResponse: myntraResponse,
  });

  return { record: updated, myntraResponse };
}

export async function deleteMyntraDiscountService(userId, id, { zeroOverride = false } = {}) {
  const existing = await findMyntraDiscountById(userId, id);
  if (!existing) {
    const err = new Error("Discount record not found.");
    err.statusCode = 404;
    throw err;
  }

  if (zeroOverride) {
    await overrideMyntraDiscountService(userId, {
      marketplaceAccountId: existing.marketplaceAccountId || null,
      startDate: existing.startDateStr,
      endDate: existing.endDateStr,
      discountType: existing.discountType || "FlatPercent",
      discountEntries: [{ sku: existing.sku, discount: 0 }],
    });
  }

  await deleteMyntraDiscountRow(userId, id);
  return { deleted: true, id };
}
