import prisma from "../config/prisma.js";
import { getMinStaffUsersRepo } from "./materialIssueNote.repository.js";

function extractSizes(product) {
  if (product?.sizeList) {
    const parsed = String(product.sizeList)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }

  const fromVariants = [];
  const seen = new Set();
  for (const v of product?.variants || []) {
    for (const attr of v.attributes || []) {
      const attrName = String(attr?.productAttribute?.attributeName || "");
      const val = String(attr?.attributeValue || "").trim();
      if (/size/i.test(attrName) && val && !seen.has(val.toLowerCase())) {
        seen.add(val.toLowerCase());
        fromVariants.push(val);
      }
    }
  }
  return fromVariants.length > 0 ? fromVariants : ["Free Size"];
}

function normalizeSizeDetails(sizeDetails, fallbackSizes = [], fallbackRate = 0) {
  if (Array.isArray(sizeDetails) && sizeDetails.length > 0) {
    return sizeDetails.map((d) => ({
      size: String(d.size || "").trim() || "Free Size",
      receivedQty: Number(d.receivedQty) || 0,
      rate: Number(d.rate) || 0,
    }));
  }
  return fallbackSizes.map((s) => ({
    size: s,
    receivedQty: 0,
    rate: Number(fallbackRate) || 0,
  }));
}

async function syncProductAndInventory(tx, userId, payload, totalQty, effectiveRate, sizeDetails) {
  if (!payload.productId) return;

  const productUpdate = {
    openingStock: Math.round(totalQty),
  };
  if (effectiveRate > 0) {
    productUpdate.productCost = effectiveRate;
  }

  await tx.product.updateMany({
    where: { id: payload.productId, userId },
    data: productUpdate,
  });

  const warehouse = await tx.warehouse.findFirst({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!warehouse) return;

  const variants = await tx.productVariant.findMany({
    where: { productId: payload.productId, isActive: true },
    select: {
      id: true,
      variantSku: true,
      attributes: {
        select: {
          attributeValue: true,
          productAttribute: { select: { attributeName: true } },
        },
      },
    },
  });

  if (variants.length === 0) return;

  const qtyBySize = new Map();
  for (const d of sizeDetails) {
    qtyBySize.set(String(d.size || "").trim().toLowerCase(), Number(d.receivedQty) || 0);
  }

  for (const variant of variants) {
    const sizeAttr = (variant.attributes || []).find((a) =>
      /size/i.test(String(a?.productAttribute?.attributeName || ""))
    );
    let matchedQty;
    if (sizeAttr?.attributeValue) {
      matchedQty = qtyBySize.get(String(sizeAttr.attributeValue).trim().toLowerCase());
    }
    if (matchedQty === undefined) {
      const skuLower = String(variant.variantSku || "").toLowerCase();
      for (const [sizeKey, q] of qtyBySize.entries()) {
        if (skuLower.endsWith(`-${sizeKey}`) || skuLower === sizeKey) {
          matchedQty = q;
          break;
        }
      }
    }
    if (matchedQty === undefined) continue;

    await tx.productInventory.upsert({
      where: {
        productVariantId_warehouseId: {
          productVariantId: variant.id,
          warehouseId: warehouse.id,
        },
      },
      create: {
        productVariantId: variant.id,
        warehouseId: warehouse.id,
        userId,
        availableStock: Math.round(matchedQty),
      },
      update: {
        availableStock: Math.round(matchedQty),
      },
    });
  }
}

export const findProductOpeningStocksRepo = async (userId, query = {}) => {
  const {
    mode = "pending",
    search = "",
    category = "All",
    page = 1,
    limit = 10,
  } = query;

  const [savedRows, products, marketplaces, labelTemplates, companies, staffUsers] =
    await Promise.all([
      prisma.productOpeningStock.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.product.findMany({
        where: { userId, isActive: true },
        select: {
          id: true,
          productName: true,
          masterSku: true,
          sku: true,
          category: true,
          brand: true,
          sizeList: true,
          imageUrl: true,
          imgfileurl: true,
          productCost: true,
          openingStock: true,
          marketplace: true,
          variants: {
            where: { isActive: true },
            select: {
              id: true,
              variantSku: true,
              cost: true,
              imageUrl: true,
              imgfileurl: true,
              attributes: {
                select: {
                  attributeValue: true,
                  productAttribute: { select: { attributeName: true } },
                },
              },
            },
            orderBy: { variantSku: "asc" },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.marketplace.findMany({
        where: { isActive: true },
        select: { marketplaceName: true },
        orderBy: { marketplaceName: "asc" },
      }),
      prisma.labelTemplate.findMany({
        where: { userId },
        select: { name: true },
        orderBy: { name: "asc" },
      }),
      prisma.company.findMany({
        where: { userId },
        select: { companyName: true, brandName: true },
        orderBy: { companyName: "asc" },
      }),
      getMinStaffUsersRepo(userId),
    ]);

  const savedBySku = new Map();
  for (const row of savedRows) {
    savedBySku.set(String(row.sku || "").trim().toLowerCase(), row);
  }

  let rows = [];
  if (mode === "completed") {
    const savedSkus = savedRows.map((r) => r.sku).filter(Boolean);
    const matchedVariants = savedSkus.length
      ? await prisma.productVariant.findMany({
          where: {
            variantSku: { in: savedSkus },
            product: { userId },
          },
          select: { id: true, variantSku: true },
        })
      : [];
    const variantIdBySku = new Map(
      matchedVariants.map((v) => [String(v.variantSku).trim().toLowerCase(), v.id])
    );

    rows = savedRows.map((r) => ({
      id: r.id,
      productId: r.productId || "",
      variantId: variantIdBySku.get(String(r.sku || "").trim().toLowerCase()) || "",
      sku: r.sku,
      masterSku: r.masterSku || "",
      productName: r.productName || r.sku,
      category: r.category || "General",
      sizeList: r.sizeList || "",
      imageUrl: r.imageUrl || "",
      openingStock: Number(r.openingStock) || 0,
      openingRate: Number(r.openingRate) || 0,
      marketplace: r.marketplace || "",
      label: r.label || "",
      companyName: r.companyName || "",
      brandName: r.brandName || "",
      sizeDetails: normalizeSizeDetails(
        r.sizeDetails,
        String(r.sizeList || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        r.openingRate
      ),
      checkedBy: r.checkedBy || "",
      isSaved: true,
    }));
  } else {
    rows = [];
    for (const p of products) {
      const productSizes = extractSizes(p);
      const baseRate = Number(p.productCost) || 0;

      if (Array.isArray(p.variants) && p.variants.length > 0) {
        for (const v of p.variants) {
          const skuVal = v.variantSku;
          if (!skuVal || savedBySku.has(String(skuVal).trim().toLowerCase())) {
            continue;
          }
          const sizeAttr = (v.attributes || []).find((a) =>
            /size/i.test(String(a?.productAttribute?.attributeName || ""))
          );
          const variantSizes = sizeAttr?.attributeValue
            ? [String(sizeAttr.attributeValue).trim()]
            : productSizes;
          const rateVal = Number(v.cost) || baseRate;

          rows.push({
            id: v.id,
            productId: p.id,
            variantId: v.id,
            sku: skuVal,
            masterSku: p.masterSku || "",
            productName: p.productName || skuVal,
            category: p.category || "General",
            sizeList: variantSizes.join(","),
            imageUrl: v.imgfileurl || v.imageUrl || p.imgfileurl || p.imageUrl || "",
            openingStock: 0,
            openingRate: rateVal,
            marketplace: p.marketplace && p.marketplace !== "All" ? p.marketplace : "",
            label: "",
            companyName: "",
            brandName: p.brand || "",
            sizeDetails: variantSizes.map((s) => ({
              size: s,
              receivedQty: 0,
              rate: rateVal,
            })),
            checkedBy: "",
            isSaved: false,
          });
        }
      } else {
        const skuVal = p.sku || p.productName || p.masterSku;
        if (!skuVal || savedBySku.has(String(skuVal).trim().toLowerCase())) {
          continue;
        }
        rows.push({
          id: p.id,
          productId: p.id,
          sku: skuVal,
          masterSku: p.masterSku || "",
          productName: p.productName || skuVal,
          category: p.category || "General",
          sizeList: productSizes.join(","),
          imageUrl: p.imgfileurl || p.imageUrl || "",
          openingStock: 0,
          openingRate: baseRate,
          marketplace: p.marketplace && p.marketplace !== "All" ? p.marketplace : "",
          label: "",
          companyName: "",
          brandName: p.brand || "",
          sizeDetails: productSizes.map((s) => ({
            size: s,
            receivedQty: 0,
            rate: baseRate,
          })),
          checkedBy: "",
          isSaved: false,
        });
      }
    }
  }

  const categorySet = new Set();
  const brandSet = new Set();
  for (const p of products) {
    if (p.category) categorySet.add(p.category);
    if (p.brand) brandSet.add(p.brand);
  }
  for (const r of savedRows) {
    if (r.category) categorySet.add(r.category);
    if (r.brandName) brandSet.add(r.brandName);
  }
  for (const c of companies) {
    if (c.brandName) brandSet.add(c.brandName);
  }

  let filtered = rows;
  if (category && category !== "All") {
    const catLower = String(category).trim().toLowerCase();
    filtered = filtered.filter(
      (r) => String(r.category || "").trim().toLowerCase() === catLower
    );
  }
  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        String(r.sku || "").toLowerCase().includes(q) ||
        String(r.masterSku || "").toLowerCase().includes(q) ||
        String(r.productName || "").toLowerCase().includes(q) ||
        String(r.category || "").toLowerCase().includes(q) ||
        String(r.sizeList || "").toLowerCase().includes(q)
    );
  }

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const start = (pageNum - 1) * limitNum;
  const items = filtered.slice(start, start + limitNum);

  return {
    items,
    total,
    page: pageNum,
    limit: limitNum,
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
    marketplaces: marketplaces.map((m) => m.marketplaceName).filter(Boolean),
    labels: labelTemplates.map((l) => l.name).filter(Boolean),
    companies: companies.map((c) => c.companyName).filter(Boolean),
    brands: Array.from(brandSet).sort((a, b) => a.localeCompare(b)),
    staffUsers,
  };
};

export const upsertProductOpeningStockRepo = async (userId, payload) => {
  const sizeDetails = normalizeSizeDetails(payload.sizeDetails);
  const totalQty = sizeDetails.reduce(
    (sum, d) => sum + (Number(d.receivedQty) || 0),
    0
  );
  const firstRate =
    sizeDetails.find((d) => Number(d.rate) > 0)?.rate ??
    Number(payload.openingRate) ??
    0;

  return prisma.$transaction(async (tx) => {
    const saved = await tx.productOpeningStock.upsert({
      where: {
        userId_sku: {
          userId,
          sku: payload.sku,
        },
      },
      create: {
        userId,
        productId: payload.productId || null,
        sku: payload.sku,
        masterSku: payload.masterSku || null,
        productName: payload.productName || null,
        category: payload.category || "General",
        sizeList: payload.sizeList || null,
        imageUrl: payload.imageUrl || null,
        openingStock: totalQty,
        openingRate: Number(firstRate) || 0,
        marketplace: payload.marketplace || null,
        label: payload.label || null,
        companyName: payload.companyName || null,
        brandName: payload.brandName || null,
        sizeDetails,
        checkedBy: payload.checkedBy || null,
      },
      update: {
        productId: payload.productId || null,
        masterSku: payload.masterSku || null,
        productName: payload.productName || null,
        category: payload.category || "General",
        sizeList: payload.sizeList || null,
        imageUrl: payload.imageUrl || null,
        openingStock: totalQty,
        openingRate: Number(firstRate) || 0,
        marketplace: payload.marketplace || null,
        label: payload.label || null,
        companyName: payload.companyName || null,
        brandName: payload.brandName || null,
        sizeDetails,
        checkedBy: payload.checkedBy || null,
      },
    });

    await syncProductAndInventory(
      tx,
      userId,
      { productId: saved.productId },
      totalQty,
      Number(firstRate) || 0,
      sizeDetails
    );

    return saved;
  });
};

export const updateProductOpeningStockByIdRepo = async (id, userId, payload) => {
  const existing = await prisma.productOpeningStock.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;

  const sizeDetails = normalizeSizeDetails(payload.sizeDetails);
  const totalQty = sizeDetails.reduce(
    (sum, d) => sum + (Number(d.receivedQty) || 0),
    0
  );
  const firstRate =
    sizeDetails.find((d) => Number(d.rate) > 0)?.rate ??
    Number(payload.openingRate) ??
    existing.openingRate ??
    0;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.productOpeningStock.update({
      where: { id },
      data: {
        openingStock: totalQty,
        openingRate: Number(firstRate) || 0,
        marketplace:
          payload.marketplace !== undefined
            ? payload.marketplace
            : existing.marketplace,
        label: payload.label !== undefined ? payload.label : existing.label,
        companyName:
          payload.companyName !== undefined
            ? payload.companyName
            : existing.companyName,
        brandName:
          payload.brandName !== undefined
            ? payload.brandName
            : existing.brandName,
        sizeDetails,
        checkedBy:
          payload.checkedBy !== undefined
            ? payload.checkedBy
            : existing.checkedBy,
      },
    });

    await syncProductAndInventory(
      tx,
      userId,
      { productId: updated.productId },
      totalQty,
      Number(firstRate) || 0,
      sizeDetails
    );

    return updated;
  });
};

export const deleteProductOpeningStockRepo = async (id, userId) => {
  const existing = await prisma.productOpeningStock.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;
  await prisma.productOpeningStock.delete({ where: { id } });
  return existing;
};
