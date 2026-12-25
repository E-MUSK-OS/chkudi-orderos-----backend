import {
  countProductVariants,
  createProductVariant,
  getProductVariants,
  getProductVariantById,
  updateProductVariant,
  deleteProductVariant,
  findProductVariantBySku,
  updateProductVariantStatus,
  getProductVariantStats,
  getProductVariantsByProductId,
  updateVariantsStatusByProduct,
} from "../repositories/productVariant.repository.js";

import { getProductById } from "../repositories/product.repository.js";
import { upsertAsinImport } from "../repositories/asinImport.repository.js";
import prisma from "../config/prisma.js";
// import { createInventoryService } from "./inventory.service.js";
// import { getDefaultWarehouse } from "../repositories/warehouse.repository.js";
import { getWarehousesByUserId } from "../repositories/warehouse.repository.js";
import {
  resolveMyntraSku,
  syncMyntraCatalogAndWarehouseForUser,
} from "../utils/myntraInventorySync.js";

const extractVariantAttributes = (variantAttributes, productAttributes, sku, product) => {
  let color = "";
  let size = "";
  let gender = "";

  const attrList = Array.isArray(variantAttributes) ? variantAttributes : [];
  for (const a of attrList) {
    const pAttr = (productAttributes || []).find(
      (pa) =>
        (a.productAttributeId && pa.id === a.productAttributeId) ||
        (a.attributeName && pa.attributeName.toLowerCase().trim() === a.attributeName.toLowerCase().trim())
    );
    const name = (
      pAttr?.attributeName ||
      a.attributeName ||
      a.productAttribute?.attributeName ||
      ""
    ).toLowerCase().trim();
    const val = (a.attributeValue !== undefined && a.attributeValue !== null ? String(a.attributeValue) : "").trim();

    if (["colour", "color"].includes(name) && val) {
      color = val;
    } else if (["size"].includes(name) && val) {
      size = val;
    } else if (["gender"].includes(name) && val) {
      gender = val;
    }
  }

  // Fallback: extract color and size from variantSku
  const rawSku = (sku || "").trim();
  if (rawSku) {
    const parts = rawSku.split("-");
    if (!color && Array.isArray(product?.colors) && product.colors.length > 0) {
      for (const c of product.colors) {
        if (parts.map((p) => p.toLowerCase()).includes(c.toLowerCase().trim())) {
          color = c.trim();
          break;
        }
      }
    }
    if (!size && parts.length >= 2) {
      let lastPart = parts[parts.length - 1].trim();
      if (/^\d+$/.test(lastPart) && parts.length >= 3) {
        lastPart = parts[parts.length - 2].trim();
      }
      size = lastPart;
    }
  }

  if (!gender && product?.gender) {
    gender = typeof product.gender === "string" ? product.gender.trim() : "";
  }

  return {
    color: color.toLowerCase(),
    size: size.toLowerCase(),
    gender: gender.toLowerCase(),
  };
};

// ======================================================
// Create Product Variant
// ======================================================

export const createProductVariantService = async (userId, data) => {
  // Product Exists
  const product = await getProductById(data.productId, userId);

  if (!product) {
    throw new Error("Product not found.");
  }

  // Maximum Variant Limit (Optional)
  const totalVariants = await countProductVariants(product.id);

  if (totalVariants >= 1000) {
    throw new Error("Maximum variant limit reached for this product.");
  }

  // Validate duplicate: Color, Size AND Gender cannot all be identical to an existing variant
  const productAttributes = await prisma.productAttribute.findMany({
    where: { productId: product.id },
  });

  const incomingAttrs = extractVariantAttributes(
    data.attributes,
    productAttributes,
    data.variantSku,
    product
  );

  const existingVariants = await prisma.productVariant.findMany({
    where: { productId: product.id },
    include: {
      attributes: {
        include: {
          productAttribute: true,
        },
      },
    },
  });

  const duplicateRecord = existingVariants.find((v) => {
    const vAttrs = extractVariantAttributes(
      v.attributes,
      productAttributes,
      v.variantSku,
      product
    );
    const sameColor = (!incomingAttrs.color && !vAttrs.color) || (incomingAttrs.color === vAttrs.color);
    const sameSize = (!incomingAttrs.size && !vAttrs.size) || (incomingAttrs.size === vAttrs.size);
    const sameGender = (!incomingAttrs.gender && !vAttrs.gender) || (incomingAttrs.gender === vAttrs.gender);

    return sameColor && sameSize && sameGender;
  });

  if (duplicateRecord) {
    throw new Error("Variant with this Color, Size and Gender already exists.");
  }

  // Duplicate Variant SKU: if already taken by another variant of this product,
  // find next available candidate suffix for internal storage uniqueness so creation succeeds
  let targetVariantSku = data.variantSku ? data.variantSku.trim() : "";
  const existingVariant = await findProductVariantBySku(
    data.productId,
    targetVariantSku,
  );

  if (existingVariant) {
    let counter = 1;
    let candidate = `${targetVariantSku}-${counter}`;
    while (await findProductVariantBySku(data.productId, candidate)) {
      counter++;
      candidate = `${targetVariantSku}-${counter}`;
    }
    targetVariantSku = candidate;
  }

  const effectiveBarcode = data.generateBarcode ? data.generateBarcode.trim() : (product.generateBarcode || "No");

  let syncedTargetWarehouses = [];
  const variant = await prisma.$transaction(async (tx) => {
    const created = await createProductVariant(
      {
        ...data,
        variantSku: targetVariantSku,
        asin: data.asin?.trim() || null,
        myntraSku: data.myntraSku?.trim() || null,
        fsnCode: data.fsnCode?.trim() || null,
        rackAddress: data.rackAddress?.trim() || null,
        generateBarcode: effectiveBarcode,
        isActive: data.isActive ?? true,
      },
      tx,
    );

    let warehouses = await getWarehousesByUserId(userId, tx);
    if (!warehouses || warehouses.length === 0) {
      const defaultWh = await tx.warehouse.create({
        data: {
          userId,
          warehouseName: "Main Warehouse",
          warehouseCode: "WH-MAIN",
          isDefault: true,
          isActive: true,
        },
      });
      warehouses = [defaultWh];
    }

    // if (!defaultWarehouse) {
    //   throw new Error("Please create a default warehouse first.");
    // }

    const hasCustomAllocations =
      Array.isArray(data.warehouseStocks) && data.warehouseStocks.length > 0;
    const allocationMap = new Map();
    if (hasCustomAllocations) {
      for (const entry of data.warehouseStocks) {
        if (entry?.warehouseId) {
          allocationMap.set(entry.warehouseId, {
            openingStock: Math.max(0, Number(entry.openingStock) || 0),
            reorderLevel: Math.max(0, Number(entry.reorderLevelStock ?? entry.reorderLevel) || 0),
          });
        }
      }
    }

    const targetWarehouses = hasCustomAllocations
      ? warehouses.filter((w) => allocationMap.has(w.id))
      : warehouses;
    syncedTargetWarehouses = targetWarehouses.map((warehouse) => {
      const custom = allocationMap.get(warehouse.id);
      return {
        warehouseId: warehouse.id,
        warehouseCode: warehouse.warehouseCode || "WH1",
        stock: custom ? custom.openingStock : (Number(product.openingStock) || 0),
      };
    });

    if (targetWarehouses.length > 0) {
      await tx.productInventory.createMany({
        data: targetWarehouses.map((warehouse) => {
          const custom = allocationMap.get(warehouse.id);
          return {
            productVariantId: created.id,
            warehouseId: warehouse.id,
            userId,
            availableStock: custom ? custom.openingStock : (Number(product.openingStock) || 0),
            reservedStock: 0,
            incomingStock: 0,
            damagedStock: 0,
            reorderLevel: custom ? custom.reorderLevel : (Number(product.reorderLevelStock) || 10),
          };
        }),
      });
    }

    // await createInventoryService(created.id, userId, tx);

    return created;
  }, { maxWait: 10000, timeout: 20000 });

  const createdMyntraSku = resolveMyntraSku(variant, product);
  if (createdMyntraSku && syncedTargetWarehouses.length > 0) {
    await syncMyntraCatalogAndWarehouseForUser(userId, {
      warehouseIds: syncedTargetWarehouses.map((w) => w.warehouseId),
      variantIds: [variant.id],
      entries: syncedTargetWarehouses.map((w) => ({
        skuCode: createdMyntraSku,
        warehouseId: w.warehouseCode,
        count: w.stock,
      })),
    });
  }

  // Sync to AsinImport table
  const effectiveRackAddress = data.rackAddress !== undefined
    ? (data.rackAddress?.trim() || null)
    : (product.rackAddress ? product.rackAddress.trim() : null);

  if (data.asin && data.asin.trim()) {
    try {
      await upsertAsinImport({
        userId,
        asin: data.asin.trim(),
        sku: data.variantSku ? data.variantSku.trim() : "",
        rackAddress: effectiveRackAddress,
        generateBarcode: effectiveBarcode,
      });
    } catch (asinErr) {
      console.error("Failed to sync variant ASIN to AsinImport:", asinErr);
    }
  }

  return variant;
};

// ======================================================
// Get All Product Variants
// ======================================================

export const getAllProductVariantsService = async (userId) => {
  return await getProductVariants(userId);
};

// ======================================================
// Get Product Variant By Id
// ======================================================

export const getProductVariantByIdService = async (id, userId) => {
  const variant = await getProductVariantById(id, userId);

  if (!variant) {
    throw new Error("Product Variant not found.");
  }

  return variant;
};

// ======================================================
// Update Product Variant
// ======================================================

export const updateProductVariantService = async (id, userId, data) => {
  const variant = await getProductVariantById(id, userId);

  if (!variant) {
    throw new Error("Product Variant not found.");
  }

  const { expectedUpdatedAt, ...updateFields } = data;
  if (expectedUpdatedAt && variant.updatedAt) {
    const expectedMs = new Date(expectedUpdatedAt).getTime();
    const actualMs = new Date(variant.updatedAt).getTime();
    if (!Number.isNaN(expectedMs) && expectedMs !== actualMs) {
      const conflictErr = new Error("Conflict: Variant was modified by another user or tab. Please reload and try again.");
      conflictErr.statusCode = 409;
      throw conflictErr;
    }
  }

  // Product Exists
  const product = await getProductById(
    data.productId ?? variant.productId,
    userId,
  );

  if (!product) {
    throw new Error("Product not found.");
  }

  // Validate duplicate: Color, Size AND Gender cannot all be identical to an existing variant
  if (data.attributes || data.variantSku) {
    const productAttributes = await prisma.productAttribute.findMany({
      where: { productId: product.id },
    });

    const targetAttrs = data.attributes !== undefined ? data.attributes : variant.attributes;
    const incomingAttrs = extractVariantAttributes(
      targetAttrs,
      productAttributes,
      data.variantSku || variant.variantSku,
      product
    );

    const existingVariants = await prisma.productVariant.findMany({
      where: { productId: product.id, id: { not: id } },
      include: {
        attributes: {
          include: {
            productAttribute: true,
          },
        },
      },
    });

    const duplicateRecord = existingVariants.find((v) => {
      const vAttrs = extractVariantAttributes(
        v.attributes,
        productAttributes,
        v.variantSku,
        product
      );
      const sameColor = (!incomingAttrs.color && !vAttrs.color) || (incomingAttrs.color === vAttrs.color);
      const sameSize = (!incomingAttrs.size && !vAttrs.size) || (incomingAttrs.size === vAttrs.size);
      const sameGender = (!incomingAttrs.gender && !vAttrs.gender) || (incomingAttrs.gender === vAttrs.gender);

      return sameColor && sameSize && sameGender;
    });

    if (duplicateRecord) {
      throw new Error("Variant with this Color, Size and Gender already exists.");
    }
  }

  // Duplicate Variant SKU: if already taken by another variant,
  // find next candidate suffix for internal storage uniqueness so update succeeds
  let finalUpdateSku = data.variantSku !== undefined ? data.variantSku.trim() : variant.variantSku;
  if (data.variantSku && data.variantSku.trim() !== variant.variantSku) {
    const existing = await findProductVariantBySku(product.id, data.variantSku.trim());

    if (existing && existing.id !== id) {
      let counter = 1;
      let candidate = `${data.variantSku.trim()}-${counter}`;
      while (await findProductVariantBySku(product.id, candidate)) {
        if (candidate.toLowerCase() === variant.variantSku.toLowerCase()) break;
        counter++;
        candidate = `${data.variantSku.trim()}-${counter}`;
      }
      finalUpdateSku = candidate;
    }
  }

  const effectiveBarcode = data.generateBarcode !== undefined
    ? (data.generateBarcode?.trim() || "No")
    : (variant.generateBarcode || product.generateBarcode || "No");

  const updated = await updateProductVariant(id, userId, {
    ...updateFields,
    ...(updateFields.variantSku !== undefined ? { variantSku: finalUpdateSku } : {}),
    ...(updateFields.asin !== undefined ? { asin: updateFields.asin?.trim() || null } : {}),
    ...(updateFields.myntraSku !== undefined ? { myntraSku: updateFields.myntraSku?.trim() || null } : {}),
    ...(updateFields.fsnCode !== undefined ? { fsnCode: updateFields.fsnCode?.trim() || null } : {}),
    ...(updateFields.rackAddress !== undefined ? { rackAddress: updateFields.rackAddress?.trim() || null } : {}),
    ...(updateFields.generateBarcode !== undefined ? { generateBarcode: updateFields.generateBarcode?.trim() || "No" } : {}),
  });

  // Sync to AsinImport table on variant update
  const effectiveAsin = (data.asin !== undefined ? data.asin : variant.asin)?.trim();
  const effectiveSku = (data.variantSku !== undefined ? data.variantSku : variant.variantSku)?.trim();
  const effectiveRackAddress = data.rackAddress !== undefined
    ? (data.rackAddress?.trim() || null)
    : (variant.rackAddress?.trim() || product.rackAddress?.trim() || null);

  if (effectiveAsin) {
    try {
      await upsertAsinImport({
        userId,
        asin: effectiveAsin,
        sku: effectiveSku || "",
        rackAddress: effectiveRackAddress,
        generateBarcode: effectiveBarcode,
      });
    } catch (asinErr) {
      console.error("Failed to sync variant ASIN to AsinImport on variant update:", asinErr);
    }
  }

  const updatedMyntraSku = resolveMyntraSku(updated, product);
  if (updatedMyntraSku) {
    const variantInvs = await prisma.productInventory.findMany({
      where: { userId, productVariantId: updated.id },
      select: {
        warehouseId: true,
        availableStock: true,
        warehouse: { select: { warehouseCode: true } },
      },
    });
    if (variantInvs.length > 0) {
      await syncMyntraCatalogAndWarehouseForUser(userId, {
        warehouseIds: variantInvs.map((inv) => inv.warehouseId),
        variantIds: [updated.id],
        entries: variantInvs.map((inv) => ({
          skuCode: updatedMyntraSku,
          warehouseId: inv.warehouse?.warehouseCode || "WH1",
          count: inv.availableStock ?? 0,
        })),
      });
    }
  }

  return updated;
};

// ======================================================
// Delete Product Variant
// ======================================================

export const deleteProductVariantService = async (id, userId) => {
  const variant = await getProductVariantById(id, userId);

  if (!variant) {
    throw new Error("Product Variant not found.");
  }

  await deleteProductVariant(id, userId);

  // Delete matching AsinImport record
  const orConditions = [];
  if (variant.asin && variant.asin.trim()) {
    orConditions.push({ asin: variant.asin.trim() });
  }
  if (variant.variantSku && variant.variantSku.trim()) {
    orConditions.push({ sku: variant.variantSku.trim() });
  }

  if (orConditions.length > 0) {
    try {
      await prisma.asinImport.deleteMany({
        where: {
          userId,
          OR: orConditions,
        },
      });
    } catch (asinErr) {
      console.error("Failed to delete AsinImport record when variant deleted:", asinErr);
    }
  }

  return true;
};

// ======================================================
// Update Product Variant Status
// ======================================================

export const updateProductVariantStatusService = async (
  id,
  userId,
  isActive,
) => {
  const variant = await getProductVariantById(id, userId);

  if (!variant) {
    throw new Error("Product Variant not found.");
  }

  await updateProductVariantStatus(id, userId, isActive);

  return await getProductVariantById(id, userId);
};

// ======================================================
// Product Variant Stats
// ======================================================

export const getProductVariantStatsService = async (userId) => {
  return await getProductVariantStats(userId);
};

export const getProductVariantsByProductIdService = async (
  productId,
  userId,
) => {
  const product = await getProductById(productId, userId);

  if (!product) {
    throw new Error("Product not found.");
  }

  return await getProductVariantsByProductId(productId, userId);
};
