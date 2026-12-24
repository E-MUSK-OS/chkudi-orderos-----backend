import fs from 'fs';
import path from 'path';
import { getProductImageDir, sanitizeFileName, findProductImageFile, findAllProductImagesForSku } from '../utils/productImagePath.js';
import {
  countProductsByUserId,
  createProduct,
  getProductsByUserId,
  getProductById,
  updateProduct,
  deleteProduct,
  findProductByAsin,
  findProductByMasterSku,
  updateProductStatus,
  getProductStats,
  upsertDropdownOption,
  getDropdownOptionsByUserId,
  getPartiesByUserId,
} from "../repositories/product.repository.js";
import { updateVariantsStatusByProduct } from "../repositories/productVariant.repository.js";
import { upsertAsinImport } from "../repositories/asinImport.repository.js";
import { applyBarcodeUpdates, barcodeUpdates } from "./productBarcodeImport.js";
import prisma from "../config/prisma.js";
import { syncProductInventoryService, syncManyProductsInventoryService } from "./inventory.service.js";
import { getAllMasterDropdownOptionsService, normalizeFieldKey, ensureFieldDefaultsInDb, getDeletedDefaultsMap } from "./settingMasters.service.js";
import { getWorkspaceDropdownManagementMode } from "./clientConfiguration.service.js";

// ======================================================
// Validate Product Attributes
// ======================================================

const validateAttributes = (attributes = []) => {
  if (!attributes?.length) {
    return;
  }

  const names = attributes.map((item) =>
    item.attributeName.trim().toLowerCase(),
  );

  const duplicates = names.filter(
    (name, index) => names.indexOf(name) !== index,
  );

  if (duplicates.length > 0) {
    throw new Error(`Duplicate attribute found: ${duplicates[0]}`);
  }
};

// ======================================================
// Create Product
// ======================================================

export const createProductService = async (userId, data) => {
  // Maximum Product Limit
  const totalProducts = await countProductsByUserId(userId);

  if (totalProducts >= 100000) {
    throw new Error(
      "Maximum limit reached. You can create up to 100000 products only.",
    );
  }

  // Duplicate ASIN Check
  if (data.asin && data.asin.trim()) {
    const existingAsin = await findProductByAsin(data.asin.trim(), userId);

    if (existingAsin) {
      throw new Error("ASIN already exists.");
    }
  }

  validateAttributes(data.attributes);

  const { warehouseStocks, ...productPayload } = data;

  const product = await createProduct({
    ...productPayload,
    asin: productPayload.asin?.trim() || null,
    myntraSku: productPayload.myntraSku?.trim() || null,
    fsnCode: productPayload.fsnCode?.trim() || null,
    generateBarcode: productPayload.generateBarcode ? productPayload.generateBarcode.trim() : "No",
    isActive: productPayload.isActive ?? true,
    userId,
  });

  // Automatically sync to AsinImport table when ASIN is provided
  if (productPayload.asin && productPayload.asin.trim()) {
    try {
      await upsertAsinImport({
        userId,
        asin: productPayload.asin.trim(),
        sku: productPayload.masterSku ? productPayload.masterSku.trim() : "",
        rackAddress: productPayload.rackAddress ? productPayload.rackAddress.trim() : null,
        generateBarcode: productPayload.generateBarcode ? productPayload.generateBarcode.trim() : "No",
      });
    } catch (asinErr) {
      console.error("Failed to sync ASIN to AsinImport:", asinErr);
    }
  }

  await autoPersistProductOptions(userId, productPayload);
  await syncProductInventoryService(product.id, userId, undefined, warehouseStocks);
  return product;
};



// ======================================================
// Get All Products
// ======================================================

export const getAllProductsService = async (userId) => {
  return await getProductsByUserId(userId);
};

// ======================================================
// Get Product By Id
// ======================================================

export const getProductByIdService = async (id, userId) => {
  const product = await getProductById(id, userId);

  if (!product) {
    throw new Error("Product not found.");
  }

  return product;
};

// ======================================================
// Update Product
// ======================================================

export const updateProductService = async (id, userId, data) => {
  const product = await getProductById(id, userId);

  if (!product) {
    throw new Error("Product not found.");
  }

  const { expectedUpdatedAt, warehouseStocks, ...updateFields } = data;
  if (expectedUpdatedAt && product.updatedAt) {
    const expectedMs = new Date(expectedUpdatedAt).getTime();
    const actualMs = new Date(product.updatedAt).getTime();
    if (!Number.isNaN(expectedMs) && expectedMs !== actualMs) {
      const conflictErr = new Error("Conflict: Product was modified by another session. Please reload and try again.");
      conflictErr.statusCode = 409;
      throw conflictErr;
    }
  }

  // Duplicate ASIN
  if (updateFields.asin && updateFields.asin.trim() && updateFields.asin.trim() !== product.asin) {
    const existing = await findProductByAsin(updateFields.asin.trim(), userId);

    if (existing) {
      throw new Error("ASIN already exists.");
    }
  }

  if (updateFields.attributes) {
    validateAttributes(updateFields.attributes);
  }

  await updateProduct(id, {
    ...updateFields,
    ...(updateFields.asin !== undefined ? { asin: updateFields.asin?.trim() || null } : {}),
    ...(updateFields.myntraSku !== undefined ? { myntraSku: updateFields.myntraSku?.trim() || null } : {}),
    ...(updateFields.fsnCode !== undefined ? { fsnCode: updateFields.fsnCode?.trim() || null } : {}),
    ...(updateFields.generateBarcode !== undefined ? { generateBarcode: updateFields.generateBarcode?.trim() || "No" } : {}),
  });

  const updatedProduct = await getProductById(id, userId);

  const barcodeVal = (data.generateBarcode !== undefined ? data.generateBarcode : updatedProduct.generateBarcode)?.trim() || "No";

  // Cascade generateBarcode to variants if updated
  if (data.generateBarcode !== undefined) {
    try {
      await prisma.productVariant.updateMany({
        where: { productId: id },
        data: { generateBarcode: barcodeVal },
      });
    } catch (vErr) {
      console.error("Failed to sync generateBarcode to product variants:", vErr);
    }
  }

  // Sync parent product to AsinImport table on update
  const effectiveAsin = (data.asin !== undefined ? data.asin : updatedProduct.asin)?.trim();
  const effectiveSku = (data.masterSku !== undefined ? data.masterSku : updatedProduct.masterSku)?.trim();
  const effectiveRack = (data.rackAddress !== undefined ? data.rackAddress : updatedProduct.rackAddress)?.trim();

  if (effectiveAsin) {
    try {
      await upsertAsinImport({
        userId,
        asin: effectiveAsin,
        sku: effectiveSku || "",
        rackAddress: effectiveRack || null,
        generateBarcode: barcodeVal,
      });
    } catch (asinErr) {
      console.error("Failed to sync ASIN to AsinImport on product update:", asinErr);
    }
  }

  // Also cascade generateBarcode to AsinImport for all child variants with an ASIN (in parallel)
  if (data.generateBarcode !== undefined) {
    try {
      const childVariants = await prisma.productVariant.findMany({
        where: { productId: id, asin: { not: null } },
        select: { asin: true, variantSku: true, rackAddress: true },
      });

      const validChildVariants = childVariants.filter((cv) => cv.asin && cv.asin.trim());
      if (validChildVariants.length > 0) {
        await Promise.allSettled(
          validChildVariants.map((cv) =>
            upsertAsinImport({
              userId,
              asin: cv.asin.trim(),
              sku: cv.variantSku ? cv.variantSku.trim() : "",
              rackAddress: cv.rackAddress ? cv.rackAddress.trim() : effectiveRack,
              generateBarcode: barcodeVal,
            })
          )
        );
      }
    } catch (cvAsinErr) {
      console.error("Failed to sync child variants to AsinImport:", cvAsinErr);
    }
  }

  await Promise.all([
    autoPersistProductOptions(userId, updateFields),
    Array.isArray(warehouseStocks) && warehouseStocks.length > 0
      ? syncProductInventoryService(product.id, userId, undefined, warehouseStocks)
      : syncManyProductsInventoryService([product.id], userId),
  ]);
  return updatedProduct;
};

// ======================================================
// Delete Product
// ======================================================

export const deleteProductService = async (id, userId) => {
  const product = await prisma.product.findFirst({
    where: { id, userId },
    include: { variants: true },
  });

  if (!product) {
    throw new Error("Product not found.");
  }

  // Collect all ASINs and SKUs related to this product and its variants
  const asinsToDelete = new Set();
  const skusToDelete = new Set();

  if (product.asin && product.asin.trim()) {
    asinsToDelete.add(product.asin.trim());
  }
  if (product.masterSku && product.masterSku.trim()) {
    skusToDelete.add(product.masterSku.trim());
  }

  if (product.variants && Array.isArray(product.variants)) {
    product.variants.forEach((v) => {
      if (v.asin && v.asin.trim()) {
        asinsToDelete.add(v.asin.trim());
      }
      if (v.variantSku && v.variantSku.trim()) {
        skusToDelete.add(v.variantSku.trim());
      }
    });
  }

  await deleteProduct(id, userId);

  // Delete related AsinImport records
  const orConditions = [];
  if (asinsToDelete.size > 0) {
    orConditions.push({ asin: { in: Array.from(asinsToDelete) } });
  }
  if (skusToDelete.size > 0) {
    orConditions.push({ sku: { in: Array.from(skusToDelete) } });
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
      console.error("Failed to delete AsinImport records when product deleted:", asinErr);
    }
  }

  return true;
};

// ======================================================
// Bulk Delete Products
// ======================================================

export const bulkDeleteProductsService = async (ids, userId) => {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .filter((id) => typeof id === "string" && id.trim())
        .map((id) => id.trim())
    )
  );

  if (uniqueIds.length === 0) {
    throw new Error("At least one product ID is required.");
  }

  const products = await prisma.product.findMany({
    where: {
      id: { in: uniqueIds },
      userId,
    },
    include: { variants: true },
  });

  if (products.length === 0) {
    throw new Error("No matching products found to delete.");
  }

  const asinsToDelete = new Set();
  const skusToDelete = new Set();
  const allVariantIds = [];
  const variantToProductMap = new Map();

  for (const product of products) {
    if (Array.isArray(product.variants)) {
      for (const v of product.variants) {
        allVariantIds.push(v.id);
        variantToProductMap.set(v.id, product.id);
      }
    }
  }

  // Check which variants are referenced in StockTransferItem (RESTRICT FK)
  const blockedProductIds = new Set();
  if (allVariantIds.length > 0) {
    const referencedTransferItems = await prisma.stockTransferItem.findMany({
      where: { productVariantId: { in: allVariantIds } },
      select: { productVariantId: true },
    });
    for (const item of referencedTransferItems) {
      const pid = variantToProductMap.get(item.productVariantId);
      if (pid) blockedProductIds.add(pid);
    }
  }

  const deletableIds = [];
  const deletableVariantIds = [];
  const skippedNames = [];

  for (const product of products) {
    if (blockedProductIds.has(product.id)) {
      skippedNames.push(product.productName || product.masterSku || product.id);
      continue;
    }

    deletableIds.push(product.id);
    if (product.asin && product.asin.trim()) {
      asinsToDelete.add(product.asin.trim());
    }
    if (product.masterSku && product.masterSku.trim()) {
      skusToDelete.add(product.masterSku.trim());
    }
    if (Array.isArray(product.variants)) {
      for (const v of product.variants) {
        deletableVariantIds.push(v.id);
        if (v.asin && v.asin.trim()) {
          asinsToDelete.add(v.asin.trim());
        }
        if (v.variantSku && v.variantSku.trim()) {
          skusToDelete.add(v.variantSku.trim());
        }
      }
    }
  }

  if (deletableIds.length === 0) {
    const err = new Error(
      "Cannot delete selected product(s) because they are referenced in Stock Transfers."
    );
    err.statusCode = 400;
    throw err;
  }

  // Detach nullable OrderItem references before deleting variants
  if (deletableVariantIds.length > 0) {
    await prisma.orderItem.updateMany({
      where: { productVariantId: { in: deletableVariantIds } },
      data: { productVariantId: null },
    });
  }

  const deleted = await prisma.product.deleteMany({
    where: {
      id: { in: deletableIds },
      userId,
    },
  });

  const orConditions = [];
  if (asinsToDelete.size > 0) {
    orConditions.push({ asin: { in: Array.from(asinsToDelete) } });
  }
  if (skusToDelete.size > 0) {
    orConditions.push({ sku: { in: Array.from(skusToDelete) } });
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
      console.error("Failed to delete AsinImport records on bulk product delete:", asinErr);
    }
  }

  return {
    deletedCount: deleted.count,
    skippedCount: skippedNames.length,
    skippedNames,
  };
};

// ======================================================
// Update Product Status
// ======================================================

export const updateProductStatusService = async (id, userId, isActive) => {
  console.log("SERVICE CALLED");

  const product = await getProductById(id, userId);

  if (!product) {
    throw new Error("Product not found.");
  }

  console.log("BEFORE PRODUCT UPDATE");

  // Product Status
  await updateProductStatus(id, isActive);

  console.log("AFTER PRODUCT UPDATE");

  // All Variant Status
  await updateVariantsStatusByProduct(id, isActive);

  console.log("AFTER VARIANT UPDATE");

  return await getProductById(id, userId);
};

// ======================================================
// Get Product Stats
// ======================================================

export const getProductStatsService = async (userId) => {
  return await getProductStats(userId);
};

// ======================================================
// Import Products From Excel
// ======================================================

import * as xlsx from "xlsx";
import { readProductProfile, parentFields, prepareCreateRows } from "../utils/productProfileImport.js";

export const importProductsFromExcelService = async (userId, fileBuffer, createProducts = false, { updateOnly = false } = {}) => {
  const serviceStartMs = Date.now();
  if (!fileBuffer) {
    throw new Error("No file uploaded.");
  }

  // Use xlsx to safely read the file buffer
  const workbook = xlsx.read(fileBuffer, { type: "buffer" });
  const profile = readProductProfile(workbook);
  let worksheet = null;
  let targetSheetName = "";

  // Look for a sheet that actually has content (skip empty instruction sheets if any)
  let rows = profile?.rows ?? null;
  if (profile) worksheet = workbook.Sheets.Products;
  for (const name of profile ? [] : workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    if (ws && ws["!ref"]) {
      const parsed = xlsx.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: false });
      if (parsed.length >= 2) {
        worksheet = ws;
        targetSheetName = name;
        rows = parsed;
        break;
      }
    }
  }

  if (!worksheet) {
    worksheet = workbook.Sheets[workbook.SheetNames[0]];
    if (worksheet) {
      rows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: "", blankrows: false });
    }
  }

  if (!worksheet || !rows) {
    throw new Error("Excel sheet is empty or contains no readable sheets.");
  }

  if (rows.length < 2) {
    throw new Error("No valid data rows found in the uploaded Excel file.");
  }
  const afterParseMs = Date.now();

  // Dynamically scan the first 10 rows to find the exact header row
  let headerRowIndex = 0;
  let maxMatchedScore = 0;

  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const candidateRow = rows[r];
    if (!Array.isArray(candidateRow) || candidateRow.length === 0) continue;
    if (r === 0 && /^master sku$/i.test(String(candidateRow[0]).trim())) break;

    let score = 0;
    candidateRow.forEach((cellVal) => {
      const clean = String(cellVal || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (clean.includes("variantsku") || clean.includes("variant") || clean === "sku") score += 3;
      if (clean.includes("asin")) score += 2;
      if (clean.includes("myntra")) score += 2;
      if (clean.includes("fsn") || clean.includes("flipkart") || clean.includes("flipkart")) score += 2;
      if (clean.includes("rack")) score += 1;
      if (clean.includes("color") || clean.includes("colour")) score += 1;
      if (clean.includes("size")) score += 1;
      if (clean.includes("gender")) score += 1;
      if (clean.includes("mastersku") || clean.includes("productname")) score += 2;
    });

    if (score > maxMatchedScore) {
      maxMatchedScore = score;
      headerRowIndex = r;
    }
  }

  const headerRow = rows[headerRowIndex];

  let colIndexVariantSku = -1;
  let hasExplicitVariantSkuCol = false;
  let colIndexProductSku = -1;
  let colIndexMasterSku = -1;
  let colIndexProductName = -1;
  let colIndexDescription = -1;
  let colIndexMarketplace = -1;
  let colIndexReferenceParty = -1;
  let colIndexWarehouse = -1;
  let colIndexCategory = -1;
  let colIndexSubCategory = -1;
  let colIndexBrand = -1;
  let colIndexUnit = -1;
  let colIndexColor = -1;
  let colIndexSize = -1;
  let colIndexGender = -1;
  let colIndexHsnCode = -1;
  let colIndexGstRate = -1;
  let colIndexCost = -1;
  let colIndexSalesRate = -1;
  let colIndexDealerRate = -1;
  let colIndexRetailRate = -1;
  let colIndexMrp = -1;
  let colIndexOpeningStock = -1;
  let colIndexOpeningRate = -1;
  let colIndexReorderStock = -1;
  let colIndexMinStock = -1;
  let colIndexProductPoints = -1;
  let colIndexIsPaired = -1;
  let colIndexBarcode = -1;
  let colIndexAvailability = -1;
  let colIndexCostMode = -1;
  let colIndexRack = -1;
  let colIndexAsin = -1;
  let colIndexMyntraSku = -1;
  let colIndexFsnCode = -1;
  let colIndexAmazon = -1;
  let colIndexMyntraFlag = -1;
  let colIndexFlipkartFlag = -1;
  let colIndexActive = -1;

  headerRow.forEach((cellVal, idx) => {
    const raw = String(cellVal || "").trim().toLowerCase();
    const clean = raw.replace(/[^a-z0-9]/g, "");

    if (
      clean === "sku" ||
      clean === "productsku" ||
      clean === "skucode" ||
      clean === "skuid"
    ) {
      colIndexProductSku = idx;
    }

    // A product summary may list several SKUs in a single read-only cell.
    if (clean === "variantskureference") return;
    // Variant SKU column match
    if (
      clean === "variantsku" ||
      clean === "variant" ||
      clean === "productvariantsku" ||
      clean === "childsku" ||
      clean === "subsku" ||
      (clean.includes("variant") && clean.includes("sku"))
    ) {
      colIndexVariantSku = idx;
      hasExplicitVariantSkuCol = true;
    } else if (
      clean === "sellersku" ||
      clean === "itemsku" ||
      clean === "sku" ||
      clean === "skucode" ||
      clean === "skuid"
    ) {
      if (colIndexVariantSku === -1) {
        colIndexVariantSku = idx;
      }
    }

    // Description / Marketplace / Reference Party / Warehouse
    if (clean === "description" || clean === "desc") {
      colIndexDescription = idx;
    }
    if (clean === "marketplace" || clean === "channel") {
      colIndexMarketplace = idx;
    }
    if (clean === "referenceparty" || clean === "refparty" || clean === "party") {
      colIndexReferenceParty = idx;
    }
    if (clean === "warehouse" || clean === "godown") {
      colIndexWarehouse = idx;
    }

    // Master SKU column match
    if (clean === "mastersku" || clean === "parentsku" || clean === "master") {
      colIndexMasterSku = idx;
    }

    // Product Name column match
    if (clean === "productname" || clean === "itemname" || clean === "product" || clean === "title" || clean === "name") {
      colIndexProductName = idx;
    }

    // Category
    if (clean === "subcategory" || clean === "subcat") {
      colIndexSubCategory = idx;
    } else if (clean === "category" || clean === "cat") {
      colIndexCategory = idx;
    }

    // Brand
    if (clean === "brand" || clean === "brandname") {
      colIndexBrand = idx;
    }

    // Unit
    if (clean === "unit" || clean === "uom") {
      colIndexUnit = idx;
    }

    // Color
    if (clean === "color" || clean === "colour") {
      colIndexColor = idx;
    }

    // Size
    if (clean === "size" || clean === "sizes" || clean === "sizelist") {
      colIndexSize = idx;
    }

    // Gender
    if (clean === "gender") {
      colIndexGender = idx;
    }

    // HSN Code
    if (clean === "hsn" || clean === "hsncode") {
      colIndexHsnCode = idx;
    }

    // GST Rate
    if (clean === "gst" || clean === "gstrate" || clean === "tax" || clean === "taxrate" || clean.startsWith("gst")) {
      colIndexGstRate = idx;
    }

    // Cost / Product Cost
    if (clean === "cost" || clean === "productcost" || clean === "purchaserate") {
      colIndexCost = idx;
    }

    // Sales Rate
    if (clean === "salesrate" || clean === "salerate" || clean === "rate" || clean === "sellingprice") {
      colIndexSalesRate = idx;
    }

    // Dealer Rate
    if (clean === "dealerrate" || clean === "dealerprice") {
      colIndexDealerRate = idx;
    }

    // Retail Rate
    if (clean === "retailrate" || clean === "retailprice") {
      colIndexRetailRate = idx;
    }

    // MRP
    if (clean === "mrp") {
      colIndexMrp = idx;
    }

    // Opening Stock
    if (clean === "openingstock" || clean === "stock" || clean === "qty" || clean === "quantity") {
      colIndexOpeningStock = idx;
    }

    // Opening Rate
    if (clean === "openingrate") {
      colIndexOpeningRate = idx;
    }

    // Re-order stock
    if (clean === "reorderlevelstock" || clean === "reorderlevel" || clean === "reorderstock" || clean === "reorder") {
      colIndexReorderStock = idx;
    }

    // Minimum stock
    if (clean === "minimumstock" || clean === "minstock") {
      colIndexMinStock = idx;
    }

    // Product Points
    if (clean === "productpoints" || clean === "productpoint" || clean === "points") {
      colIndexProductPoints = idx;
    }

    if (clean === "generatebarcode") {
      colIndexBarcode = idx;
      return;
    }
    // Is Paired
    if (clean === "ispaired" || clean === "paired") {
      colIndexIsPaired = idx;
    }

    // Availability
    if (clean === "availability" || clean === "available") {
      colIndexAvailability = idx;
    }

    // Cost Applying Mode
    if (clean === "costapplyingmode" || clean === "costmode") {
      colIndexCostMode = idx;
    }

    // ASIN column match
    if (clean === "asin") {
      colIndexAsin = idx;
    }

    // Marketplace Yes/No flag columns
    if (clean === "amazon") {
      colIndexAmazon = idx;
    }
    if (clean === "myntra") {
      colIndexMyntraFlag = idx;
    }
    if (clean === "flipkart") {
      colIndexFlipkartFlag = idx;
    }

    // Myntra SKU column match
    if (clean === "myntrasku") {
      colIndexMyntraSku = idx;
    }

    // FSN Code column match
    if (clean === "fsncode" || clean === "fsn") {
      colIndexFsnCode = idx;
    }

    // Rack Address column match
    if (clean === "rack" || clean === "rackaddress" || clean === "racklocation") {
      colIndexRack = idx;
    }

    // Active status
    if (clean === "active" || clean === "status" || clean === "isactive") {
      colIndexActive = idx;
    }
  });

  if (createProducts && !profile) {
    const channels = [colIndexAsin, colIndexMyntraSku, colIndexFsnCode];
    const candidates = new Set();
    for (const row of rows.slice(headerRowIndex + 1)) {
      if (!channels.some(i => row[i])) continue;
      for (const index of [colIndexVariantSku, ...channels]) {
        if (row[index]) candidates.add(String(row[index]).trim());
      }
    }
    const saved = candidates.size ? await prisma.productVariant.findMany({
      where: { product: { userId }, variantSku: { in: [...candidates], mode: "insensitive" } },
      select: { variantSku: true, asin: true, myntraSku: true, fsnCode: true, product: { select: { masterSku: true } } },
    }) : [];
    const indexes = prepareCreateRows(rows, headerRowIndex, {
      master: colIndexMasterSku, variant: colIndexVariantSku,
      channels,
    }, saved);
    colIndexMasterSku = indexes.master;
    colIndexVariantSku = indexes.variant;
    hasExplicitVariantSkuCol = true;
  }

  // Track standard indices so standard columns don't pollute dynamic attributes
  const standardIndices = new Set([
    colIndexVariantSku,
    colIndexProductSku,
    colIndexMasterSku,
    colIndexProductName,
    colIndexDescription,
    colIndexMarketplace,
    colIndexReferenceParty,
    colIndexWarehouse,
    colIndexCategory,
    colIndexSubCategory,
    colIndexBrand,
    colIndexUnit,
    colIndexColor,
    colIndexSize,
    colIndexGender,
    colIndexHsnCode,
    colIndexGstRate,
    colIndexCost,
    colIndexSalesRate,
    colIndexDealerRate,
    colIndexRetailRate,
    colIndexMrp,
    colIndexOpeningStock,
    colIndexOpeningRate,
    colIndexReorderStock,
    colIndexMinStock,
    colIndexProductPoints,
    colIndexIsPaired,
    colIndexBarcode,
    colIndexAvailability,
    colIndexCostMode,
    colIndexRack,
    colIndexAsin,
    colIndexMyntraSku,
    colIndexFsnCode,
    colIndexAmazon,
    colIndexMyntraFlag,
    colIndexFlipkartFlag,
    colIndexActive,
  ]);

  // Collect any other dynamic attribute columns (e.g. Material, Storage, RAM, etc.)
  const dynamicAttributeCols = [];
  headerRow.forEach((cellVal, idx) => {
    if (!standardIndices.has(idx)) {
      const headerName = String(cellVal || "").trim();
      const lower = headerName.toLowerCase();
      if (
        headerName &&
        !["status", "action", "img", "image", "actions"].includes(lower)
      ) {
        dynamicAttributeCols.push({ headerName, colIndex: idx });
      }
    }
  });

  const isVariantSheet = colIndexVariantSku !== -1;
  const isLegacyProductSheet = !isVariantSheet && colIndexMasterSku !== -1;

  if (!isVariantSheet && !isLegacyProductSheet) {
    throw new Error(
      "Could not detect a SKU or Variant SKU column in the uploaded sheet. Please ensure the header row includes a 'Variant SKU' column. You can download the demo sheet for reference."
    );
  }

  const errors = [];
  let importedCount = 0;
  let updatedCount = 0;
  const affectedProducts = new Map();

  // Helper: execute a single PostgreSQL bulk UPDATE "Product" for all staged scalar fields
  const flushBulkProductUpdates = async (pendingProductUpdates) => {
    if (pendingProductUpdates.size === 0) return;

    const entries = Array.from(pendingProductUpdates.entries());
    const ids = [];
    const productNames = [];
    const skus = [];
    const masterSkus = [];
    const categories = [];
    const subCategories = [];
    const brands = [];
    const units = [];
    const genders = [];
    const hsnCodes = [];
    const descriptions = [];
    const marketplaces = [];
    const referenceParties = [];
    const mrps = [];
    const rackAddresses = [];
    const asins = [];
    const myntraSkus = [];
    const fsnCodes = [];
    const sizeLists = [];
    const gstRates = [];
    const productCosts = [];
    const dealerRates = [];
    const retailRates = [];
    const openingStocks = [];
    const minimumStocks = [];
    const reorderLevelStocks = [];
    const productPointsList = [];
    const availabilities = [];
    const isPairedList = [];
    const isActiveList = [];
    const colorUpdates = [];

    for (const [productId, staged] of entries) {
      const d = staged.data || {};
      ids.push(productId);
      productNames.push(d.productName ?? null);
      skus.push(d.sku ?? null);
      masterSkus.push(d.masterSku ?? null);
      categories.push(d.category ?? null);
      subCategories.push(d.subCategory ?? null);
      brands.push(d.brand ?? null);
      units.push(d.unit ?? null);
      genders.push(d.gender ?? null);
      hsnCodes.push(d.hsnCode ?? null);
      descriptions.push(d.description ?? null);
      marketplaces.push(d.marketplace ?? null);
      referenceParties.push(d.referenceParty ?? null);
      mrps.push(d.mrp ?? null);
      rackAddresses.push(d.rackAddress ?? null);
      asins.push(d.asin ?? null);
      myntraSkus.push(d.myntraSku ?? null);
      fsnCodes.push(d.fsnCode ?? null);
      sizeLists.push(staged.sizesChanged ? staged.sizes.join(", ") : null);
      gstRates.push(d.gstRate ?? null);
      productCosts.push(d.productCost ?? null);
      dealerRates.push(d.dealerRate ?? null);
      retailRates.push(d.retailRate ?? null);
      openingStocks.push(d.openingStock ?? null);
      minimumStocks.push(d.minimumStock ?? null);
      reorderLevelStocks.push(d.reorderLevelStock ?? null);
      productPointsList.push(d.productPoints ?? null);
      availabilities.push(d.availability ?? null);
      isPairedList.push(typeof d.isPaired === "boolean" ? d.isPaired : null);
      isActiveList.push(typeof d.isActive === "boolean" ? d.isActive : null);

      if (staged.colorsChanged) {
        colorUpdates.push({ id: productId, colors: staged.colors });
      }
    }

    await prisma.$executeRaw`
      UPDATE "Product" AS p
      SET
        "productName" = COALESCE(v.product_name, p."productName"),
        "sku" = COALESCE(v.sku, p."sku"),
        "masterSku" = COALESCE(v.master_sku, p."masterSku"),
        "category" = COALESCE(v.category, p."category"),
        "subCategory" = COALESCE(v.sub_category, p."subCategory"),
        "brand" = COALESCE(v.brand, p."brand"),
        "unit" = COALESCE(v.unit, p."unit"),
        "gender" = COALESCE(v.gender, p."gender"),
        "hsnCode" = COALESCE(v.hsn_code, p."hsnCode"),
        "description" = COALESCE(v.description, p."description"),
        "marketplace" = COALESCE(v.marketplace, p."marketplace"),
        "referenceParty" = COALESCE(v.reference_party, p."referenceParty"),
        "mrp" = COALESCE(v.mrp, p."mrp"),
        "rackAddress" = COALESCE(v.rack_address, p."rackAddress"),
        "asin" = COALESCE(v.asin, p."asin"),
        "myntraSku" = COALESCE(v.myntra_sku, p."myntraSku"),
        "fsnCode" = COALESCE(v.fsn_code, p."fsnCode"),
        "sizeList" = COALESCE(v.size_list, p."sizeList"),
        "gstRate" = COALESCE(v.gst_rate, p."gstRate"),
        "productCost" = COALESCE(v.product_cost, p."productCost"),
        "dealerRate" = COALESCE(v.dealer_rate, p."dealerRate"),
        "retailRate" = COALESCE(v.retail_rate, p."retailRate"),
        "openingStock" = COALESCE(v.opening_stock, p."openingStock"),
        "minimumStock" = COALESCE(v.minimum_stock, p."minimumStock"),
        "reorderLevelStock" = COALESCE(v.reorder_level_stock, p."reorderLevelStock"),
        "productPoints" = COALESCE(v.product_points, p."productPoints"),
        "availability" = COALESCE(v.availability, p."availability"),
        "isPaired" = COALESCE(v.is_paired, p."isPaired"),
        "isActive" = COALESCE(v.is_active, p."isActive"),
        "updatedAt" = NOW()
      FROM unnest(
        ${ids}::text[],
        ${productNames}::text[],
        ${skus}::text[],
        ${masterSkus}::text[],
        ${categories}::text[],
        ${subCategories}::text[],
        ${brands}::text[],
        ${units}::text[],
        ${genders}::text[],
        ${hsnCodes}::text[],
        ${descriptions}::text[],
        ${marketplaces}::text[],
        ${referenceParties}::text[],
        ${mrps}::text[],
        ${rackAddresses}::text[],
        ${asins}::text[],
        ${myntraSkus}::text[],
        ${fsnCodes}::text[],
        ${sizeLists}::text[],
        ${gstRates}::double precision[],
        ${productCosts}::double precision[],
        ${dealerRates}::double precision[],
        ${retailRates}::double precision[],
        ${openingStocks}::integer[],
        ${minimumStocks}::integer[],
        ${reorderLevelStocks}::integer[],
        ${productPointsList}::double precision[],
        ${availabilities}::text[],
        ${isPairedList}::boolean[],
        ${isActiveList}::boolean[]
      ) AS v(
        id, product_name, sku, master_sku, category, sub_category, brand, unit,
        gender, hsn_code, description, marketplace, reference_party, mrp,
        rack_address, asin, myntra_sku, fsn_code, size_list, gst_rate,
        product_cost, dealer_rate, retail_rate, opening_stock, minimum_stock,
        reorder_level_stock, product_points, availability, is_paired, is_active
      )
      WHERE p."id" = v.id
    `;

    for (const cu of colorUpdates) {
      await prisma.$executeRaw`
        UPDATE "Product" SET "colors" = ${cu.colors}::text[] WHERE "id" = ${cu.id}
      `;
    }
  };

  // Helper: persist only genuinely new dropdown option values (avoids redundant upserts)
  const flushNewDropdownOptions = async (uniqueOptionValues) => {
    const hasAny = Object.values(uniqueOptionValues).some((s) => s.size > 0);
    if (!hasAny) return;

    const existingOpts = await prisma.dropdownOption.findMany({
      where: { userId },
      select: { field: true, value: true },
    });
    const existingSet = new Set(
      existingOpts.map((o) => `${String(o.field || "").toLowerCase()}:${String(o.value || "").toLowerCase().trim()}`)
    );

    const tasks = [];
    for (const [field, valSet] of Object.entries(uniqueOptionValues)) {
      for (const val of valSet) {
        const key = `${field.toLowerCase()}:${val.toLowerCase().trim()}`;
        if (!existingSet.has(key)) {
          tasks.push(() => upsertDropdownOption(userId, { field, value: val }));
        }
      }
    }
    for (let i = 0; i < tasks.length; i += 10) {
      await Promise.all(tasks.slice(i, i + 10).map((fn) => fn()));
    }
  };

  const isUpdateUpload = Boolean(updateOnly || targetSheetName === "Product_Update");

  // --------------------------------------------------------------------------
  // BRANCH A: Variant SKU Sheet (Creates new products/variants or updates existing)
  // --------------------------------------------------------------------------
  if (isVariantSheet) {
    const dataStartRow = headerRowIndex + 1;

    // Collect only the Variant SKUs present in this sheet for fast targeted DB lookup
    const sheetVariantSkusSet = new Set();
    for (let r = dataStartRow; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row) || row.length === 0) continue;
      const vSku = String(row[colIndexVariantSku] || "").trim();
      if (vSku) sheetVariantSkusSet.add(vSku);
    }
    const sheetVariantSkus = Array.from(sheetVariantSkusSet);
    const needsVariantAttrs =
      colIndexColor !== -1 ||
      colIndexSize !== -1 ||
      colIndexGender !== -1 ||
      dynamicAttributeCols.length > 0;

    const variantInclude = {
      product: {
        include: needsVariantAttrs ? { attributes: true } : undefined,
      },
      ...(needsVariantAttrs
        ? { attributes: { include: { productAttribute: true } } }
        : {}),
    };

    // Prefetch all user products (for O(1) parent/SKU lookups without per-row findFirst)
    // and targeted matched variants in parallel
    const [allUserProducts, matchedVariants] = await Promise.all([
      prisma.product.findMany({
        where: { userId },
        include: { attributes: true },
      }),
      sheetVariantSkus.length > 0
        ? prisma.productVariant.findMany({
            where: {
              product: { userId },
              variantSku: { in: sheetVariantSkus },
            },
            include: variantInclude,
          })
        : Promise.resolve([]),
    ]);

    const productByMasterMap = new Map();
    const productBySkuMap = new Map();
    for (const p of allUserProducts) {
      if (p.masterSku) productByMasterMap.set(p.masterSku.toLowerCase().trim(), p);
      if (p.sku) productBySkuMap.set(p.sku.toLowerCase().trim(), p);
    }

    const variantBySkuMap = new Map();
    const variantByParent = new Map();
    const pairKey = (master, sku) => JSON.stringify([master.trim().toLowerCase(), sku.trim().toLowerCase()]);
    const ambiguousSkus = new Set();
    const indexVariant = v => {
      if (!v.variantSku) return;
      const key = v.variantSku.toLowerCase().trim();
      if (variantBySkuMap.has(key) && variantBySkuMap.get(key).id !== v.id) ambiguousSkus.add(key);
      variantBySkuMap.set(key, v);
      variantByParent.set(pairKey(v.product.masterSku, key), v);
    };
    matchedVariants.forEach(indexVariant);

    // Fallback case-insensitive lookup only for SKUs not matched by exact case or parent SKU
    const unmatchedSkus = sheetVariantSkus.filter((s) => {
      const lower = s.toLowerCase();
      if (variantBySkuMap.has(lower)) return false;
      if (!hasExplicitVariantSkuCol && (productBySkuMap.has(lower) || productByMasterMap.has(lower))) {
        return false;
      }
      return true;
    });
    if (unmatchedSkus.length > 0 && unmatchedSkus.length <= 200) {
      const ciVariants = await prisma.productVariant.findMany({
        where: {
          product: { userId },
          OR: unmatchedSkus.map((s) => ({
            variantSku: { equals: s, mode: "insensitive" },
          })),
        },
        include: variantInclude,
      });
      ciVariants.forEach(indexVariant);
    }

    const variantUpdate = !createProducts && isUpdateUpload &&
      hasExplicitVariantSkuCol && colIndexMasterSku >= 0;
    let barcodeRows = rows;
    if (variantUpdate) {
      // Validate the entire sheet before writing. A variant SKU can recur under another master.
      const seenPairs = new Set();
      barcodeRows = rows.map((row, index) => {
        if (index < dataStartRow) return row;
        const pair = pairKey(String(row[colIndexMasterSku] ?? ""), String(row[colIndexVariantSku] ?? ""));
        if (seenPairs.has(pair) || !variantByParent.has(pair)) {
          throw new Error(`Row ${index + 1}: use one row per existing Master SKU and Variant SKU pair.`);
        }
        seenPairs.add(pair);
        if (colIndexBarcode < 0) return row;
        const copy = [...row];
        copy[colIndexVariantSku] = pair;
        return copy;
      });
    }
    const barcodes = barcodeUpdates(barcodeRows, dataStartRow, colIndexVariantSku, colIndexBarcode,
      variantUpdate ? variantByParent : variantBySkuMap, variantUpdate ? new Set() : ambiguousSkus);
    const afterPrefetchMs = Date.now();
    const startTotalMs = Date.now();
    const pendingVariantUpdatesList = [];
    const pendingAttrUpdatesList = [];
    const pendingAttrCreatesList = [];
    const pendingProductUpdates = new Map();
    const pendingNewProductsMap = new Map();
    const pendingProductAttrsToCreate = new Map();
    const pendingNewVariantsList = [];
    const newProductKeysNeedingSync = new Set();
    const newProductWarehouseMap = new Map();
    const pendingVariantStockUpdates = [];
    const pendingProductStockUpdates = [];
    const pendingAsinImports = new Map();
    const pendingMyntraImports = new Map();
    const pendingFlipkartImports = new Map();
    const uniqueOptionValues = {
      category: new Set(),
      brand: new Set(),
      unit: new Set(),
      gender: new Set(),
      rackAddress: new Set(),
    };
    const productsNeedingInventorySync = new Set();

    const runInBatches = async (tasks, batchSize = 25) => {
      for (let i = 0; i < tasks.length; i += batchSize) {
        await Promise.all(tasks.slice(i, i + batchSize).map((fn) => fn()));
      }
    };

    const stageProductChanges = (product, fields) => {
      const parent = profile?.parents.get(fields.masterSku.toLowerCase());
      if (parent) {
        const summary = parentFields(parent);
        fields = { ...fields, ...summary, cost: summary.productCost };
      }
      const stagedProduct = pendingProductUpdates.get(product.id) || {
        colors: Array.isArray(product.colors) ? [...product.colors] : [],
        sizes: product.sizeList
          ? product.sizeList.split(",").map((s) => s.trim()).filter(Boolean)
          : [],
        colorsChanged: false,
        sizesChanged: false,
        data: {},
      };
      if (fields.color && !stagedProduct.colors.includes(fields.color)) {
        stagedProduct.colors.push(fields.color);
        stagedProduct.colorsChanged = true;
      }
      if (fields.size && !stagedProduct.sizes.includes(fields.size)) {
        stagedProduct.sizes.push(fields.size);
        stagedProduct.sizesChanged = true;
      }
      if (fields.productName && fields.productName !== (product.productName || "")) stagedProduct.data.productName = fields.productName;
      if (colIndexProductSku !== -1 && fields.productSku && fields.productSku !== (product.sku || "")) stagedProduct.data.sku = fields.productSku;
      if (colIndexMasterSku !== -1 && fields.masterSku && fields.masterSku !== (product.masterSku || "")) stagedProduct.data.masterSku = fields.masterSku;
      if (fields.category && fields.category !== (product.category || "")) stagedProduct.data.category = fields.category;
      if (fields.subCategory && fields.subCategory !== (product.subCategory || "")) stagedProduct.data.subCategory = fields.subCategory;
      if (fields.brand && fields.brand !== (product.brand || "")) stagedProduct.data.brand = fields.brand;
      if (fields.unit && fields.unit !== (product.unit || "")) stagedProduct.data.unit = fields.unit;
      if (fields.gender && fields.gender !== (product.gender || "")) stagedProduct.data.gender = fields.gender;
      if (fields.hsnCode && fields.hsnCode !== (product.hsnCode || "")) stagedProduct.data.hsnCode = fields.hsnCode;
      if (fields.description && fields.description !== (product.description || "")) stagedProduct.data.description = fields.description;
      if (fields.marketplace && fields.marketplace !== (product.marketplace || "")) stagedProduct.data.marketplace = fields.marketplace;
      if (fields.referenceParty && fields.referenceParty !== (product.referenceParty || "")) stagedProduct.data.referenceParty = fields.referenceParty;
      if (fields.gstRate !== null && fields.gstRate !== undefined && fields.gstRate !== product.gstRate) stagedProduct.data.gstRate = fields.gstRate;
      if (fields.cost !== null && fields.cost !== undefined && fields.cost !== product.productCost) stagedProduct.data.productCost = fields.cost;
      if (fields.dealerRate !== null && fields.dealerRate !== undefined && fields.dealerRate !== product.dealerRate) stagedProduct.data.dealerRate = fields.dealerRate;
      if (fields.retailRate !== null && fields.retailRate !== undefined && fields.retailRate !== product.retailRate) stagedProduct.data.retailRate = fields.retailRate;
      if (fields.mrp !== null && fields.mrp !== undefined && fields.mrp !== (product.mrp || "")) stagedProduct.data.mrp = fields.mrp;
      if (fields.openingStock !== null && fields.openingStock !== undefined && fields.openingStock !== product.openingStock) stagedProduct.data.openingStock = fields.openingStock;
      if (fields.minStock !== null && fields.minStock !== undefined && fields.minStock !== product.minimumStock) stagedProduct.data.minimumStock = fields.minStock;
      if (fields.reorderStock !== null && fields.reorderStock !== undefined && fields.reorderStock !== product.reorderLevelStock) stagedProduct.data.reorderLevelStock = fields.reorderStock;
      if (fields.rackAddress && fields.rackAddress !== (product.rackAddress || "")) stagedProduct.data.rackAddress = fields.rackAddress;
      if (fields.asin && fields.asin !== (product.asin || "")) stagedProduct.data.asin = fields.asin;
      if (fields.myntraSku && fields.myntraSku !== (product.myntraSku || "")) stagedProduct.data.myntraSku = fields.myntraSku;
      if (fields.fsnCode && fields.fsnCode !== (product.fsnCode || "")) stagedProduct.data.fsnCode = fields.fsnCode;
      if (fields.productPoints !== null && fields.productPoints !== undefined && fields.productPoints !== product.productPoints) stagedProduct.data.productPoints = fields.productPoints;
      if (typeof fields.isPaired === "boolean" && fields.isPaired !== product.isPaired) stagedProduct.data.isPaired = fields.isPaired;
      if (fields.availability && fields.availability !== (product.availability || "")) stagedProduct.data.availability = fields.availability;
      if (typeof fields.isActive === "boolean" && fields.isActive !== product.isActive) stagedProduct.data.isActive = fields.isActive;

      if (
        stagedProduct.colorsChanged ||
        stagedProduct.sizesChanged ||
        Object.keys(stagedProduct.data).length > 0
      ) {
        pendingProductUpdates.set(product.id, stagedProduct);
      }
    };

    for (let rowNum = dataStartRow; rowNum < rows.length; rowNum++) {
      const row = rows[rowNum];
      if (!Array.isArray(row) || row.length === 0) continue;

      const variantSkuRaw = colIndexVariantSku !== -1 ? row[colIndexVariantSku] : "";
      const variantSku = String(variantSkuRaw || "").trim();
      const productSku = colIndexProductSku !== -1 ? String(row[colIndexProductSku] || "").trim() : "";
      const masterSkuRaw = colIndexMasterSku !== -1 ? row[colIndexMasterSku] : "";
      const productName = colIndexProductName !== -1 ? String(row[colIndexProductName] || "").trim() : "";

      if (!variantSku && !String(masterSkuRaw || "").trim() && !productSku && !productName) {
        continue;
      }

      let masterSku = String(masterSkuRaw || "").trim();
      if (!masterSku) {
        if (variantSku) {
          const lastDash = variantSku.lastIndexOf("-");
          masterSku = lastDash > 0 ? variantSku.slice(0, lastDash) : variantSku;
        } else {
          masterSku = productSku || productName;
        }
      }
      const category = colIndexCategory !== -1 ? String(row[colIndexCategory] || "").trim() : "";
      const subCategory = colIndexSubCategory !== -1 ? String(row[colIndexSubCategory] || "").trim() : "";
      const brand = colIndexBrand !== -1 ? String(row[colIndexBrand] || "").trim() : "";
      const unit = colIndexUnit !== -1 ? String(row[colIndexUnit] || "").trim() : "";
      const color = colIndexColor !== -1 ? String(row[colIndexColor] || "").trim() : "";
      const rawSize = colIndexSize !== -1 ? String(row[colIndexSize] || "").trim() : "";
      const sizeTokens = variantUpdate ? [rawSize] : rawSize
        ? rawSize.split(",").map((s) => s.trim()).filter(Boolean)
        : [""];
      const baseVariantSku = variantSku;
      const optNumCell = (colIdx) => {
        if (colIdx === -1) return null;
        const raw = String(row[colIdx] ?? "").trim();
        if (!raw) return null;
        const n = Number(raw);
        return Number.isFinite(n) ? n : null;
      };
      const optIntCell = (colIdx) => {
        const n = optNumCell(colIdx);
        return n !== null ? Math.trunc(n) : null;
      };

      const gender = colIndexGender !== -1 ? String(row[colIndexGender] || "").trim() : "";
      const hsnCode = colIndexHsnCode !== -1 ? String(row[colIndexHsnCode] || "").trim() : "";
      const description = colIndexDescription !== -1 ? String(row[colIndexDescription] || "").trim() : "";
      const marketplace = colIndexMarketplace !== -1 ? String(row[colIndexMarketplace] || "").trim() : "";
      const referenceParty = colIndexReferenceParty !== -1 ? String(row[colIndexReferenceParty] || "").trim() : "";
      const warehouseNames =
        colIndexWarehouse !== -1
          ? String(row[colIndexWarehouse] || "")
              .split(",")
              .map((w) => w.trim())
              .filter(Boolean)
          : [];
      const gstRate = optNumCell(colIndexGstRate);
      const cost = optNumCell(colIndexCost);
      const dealerRate = optNumCell(colIndexDealerRate);
      const retailRate = optNumCell(colIndexRetailRate);
      const mrp = colIndexMrp !== -1 && String(row[colIndexMrp] ?? "").trim() ? String(row[colIndexMrp]).trim() : null;
      const openingStock = optIntCell(colIndexOpeningStock);
      const openingRate = optNumCell(colIndexOpeningRate);
      const reorderStock = optIntCell(colIndexReorderStock);
      const minStock = optIntCell(colIndexMinStock);
      const productPoints = optNumCell(colIndexProductPoints);
      const isPairedRaw = colIndexIsPaired !== -1 ? String(row[colIndexIsPaired] || "").trim().toLowerCase() : "";
      const isPaired = isPairedRaw ? ["yes", "true", "1"].includes(isPairedRaw) : null;
      const availability = colIndexAvailability !== -1 ? String(row[colIndexAvailability] || "").trim() : "";
      const activeRaw = colIndexActive !== -1 ? String(row[colIndexActive] || "").trim().toLowerCase() : "";
      const isActive = activeRaw ? ["yes", "true", "1", "active"].includes(activeRaw) : null;
      const asin = colIndexAsin !== -1 ? String(row[colIndexAsin] || "").trim() : "";
      const myntraSku = colIndexMyntraSku !== -1 ? String(row[colIndexMyntraSku] || "").trim() : "";
      const fsnCode = colIndexFsnCode !== -1 ? String(row[colIndexFsnCode] || "").trim() : "";
      const rackAddress = colIndexRack !== -1 ? String(row[colIndexRack] || "").trim() : "";

      // Auto-detect marketplace from filled ASIN / Myntra SKU / FSN Code OR Yes/No columns (Amazon, Myntra, Flipkart)
      const isYesFlag = (colIdx) =>
        colIdx !== -1 && ["yes", "true", "1", "y"].includes(String(row[colIdx] || "").trim().toLowerCase());
      const detectedMps = [];
      if (asin || isYesFlag(colIndexAmazon)) detectedMps.push("Amazon");
      if (myntraSku || isYesFlag(colIndexMyntraFlag)) detectedMps.push("Myntra");
      if (fsnCode || isYesFlag(colIndexFlipkartFlag)) detectedMps.push("Flipkart");
      const effectiveMarketplace =
        marketplace && marketplace.toLowerCase() !== "all"
          ? marketplace
          : detectedMps.length > 0
            ? detectedMps.join(", ")
            : marketplace || "";

      for (const size of sizeTokens) {
        let rowVariantSku = baseVariantSku;
        if (rowVariantSku && sizeTokens.length > 1 && size) {
          if (!rowVariantSku.toLowerCase().endsWith(`-${size.toLowerCase()}`)) {
            rowVariantSku = `${rowVariantSku}-${size}`;
          }
        } else if (!rowVariantSku && (color || size)) {
          rowVariantSku = [masterSku, color, size].filter(Boolean).join("-");
        }

        const variantSku = rowVariantSku;

      try {
        // O(1) lookup from prefetched variants map (only when variantSku is provided)
        const explicitMaster = Boolean(String(masterSkuRaw ?? "").trim());
        const existingVariant = explicitMaster
          ? variantByParent.get(pairKey(masterSku, variantSku))
          : variantBySkuMap.get(variantSku.toLowerCase());
        if (!explicitMaster && ambiguousSkus.has(variantSku.toLowerCase())) {
          throw new Error("Variant SKU matches multiple products. Include Master SKU.");
        }

        let product = null;

        if (existingVariant) {
          product = existingVariant.product;

          // 1. Update Variant fields only if changed
          const variantUpdateData = {};
          if (asin && asin !== (existingVariant.asin || "")) variantUpdateData.asin = asin;
          if (myntraSku && myntraSku !== (existingVariant.myntraSku || "")) variantUpdateData.myntraSku = myntraSku;
          if (fsnCode && fsnCode !== (existingVariant.fsnCode || "")) variantUpdateData.fsnCode = fsnCode;
          if (rackAddress && rackAddress !== (existingVariant.rackAddress || "")) variantUpdateData.rackAddress = rackAddress;
          if (profile || variantUpdate || isUpdateUpload) {
            if (isActive !== null && existingVariant.isActive !== isActive) variantUpdateData.isActive = isActive;
          } else if (existingVariant.isActive === false) variantUpdateData.isActive = true;

          if (Object.keys(variantUpdateData).length > 0) {
            pendingVariantUpdatesList.push({
              id: existingVariant.id,
              asin: variantUpdateData.asin ?? null,
              myntraSku: variantUpdateData.myntraSku ?? null,
              fsnCode: variantUpdateData.fsnCode ?? null,
              rackAddress: variantUpdateData.rackAddress ?? null,
              isActive: variantUpdateData.isActive ?? null,
            });
          }

          // 2. Ensure parent product has attributes (Colour, Size, Gender)
          const prodAttrs = Array.isArray(product.attributes) ? product.attributes : [];
          let colorAttr = prodAttrs.find((a) =>
            ["colour", "color"].includes(a.attributeName.toLowerCase().trim())
          );
          let sizeAttr = prodAttrs.find((a) =>
            ["size"].includes(a.attributeName.toLowerCase().trim())
          );
          let genderAttr = prodAttrs.find((a) =>
            ["gender"].includes(a.attributeName.toLowerCase().trim())
          );

          if (!colorAttr && color) {
            colorAttr = await prisma.productAttribute.create({
              data: { productId: product.id, userId, attributeName: "Colour" },
            });
            prodAttrs.push(colorAttr);
          }
          if (!sizeAttr && size) {
            sizeAttr = await prisma.productAttribute.create({
              data: { productId: product.id, userId, attributeName: "Size" },
            });
            prodAttrs.push(sizeAttr);
          }
          if (!genderAttr && gender) {
            genderAttr = await prisma.productAttribute.create({
              data: { productId: product.id, userId, attributeName: "Gender" },
            });
            prodAttrs.push(genderAttr);
          }

          // 3. Update variant attribute values only if changed or missing
          const varAttrs = Array.isArray(existingVariant.attributes) ? existingVariant.attributes : [];
          if (color && colorAttr) {
            const hasCol = varAttrs.find(
              (a) =>
                a.productAttributeId === colorAttr.id ||
                ["colour", "color"].includes(
                  a.productAttribute?.attributeName?.toLowerCase().trim() || ""
                )
            );
            if (hasCol) {
              if ((hasCol.attributeValue || "") !== color) {
                pendingAttrUpdatesList.push({ id: hasCol.id, attributeValue: color });
              }
            } else {
              pendingAttrCreatesList.push({
                productVariantId: existingVariant.id,
                productAttributeId: colorAttr.id,
                attributeValue: color,
              });
            }
          }

          if (size && sizeAttr) {
            const hasSz = varAttrs.find(
              (a) =>
                a.productAttributeId === sizeAttr.id ||
                ["size"].includes(
                  a.productAttribute?.attributeName?.toLowerCase().trim() || ""
                )
            );
            if (hasSz) {
              if ((hasSz.attributeValue || "") !== size) {
                pendingAttrUpdatesList.push({ id: hasSz.id, attributeValue: size });
              }
            } else {
              pendingAttrCreatesList.push({
                productVariantId: existingVariant.id,
                productAttributeId: sizeAttr.id,
                userId: product.userId || userId,
                attributeValue: size,
              });
            }
          }

          if (gender && genderAttr) {
            const hasG = varAttrs.find(
              (a) =>
                a.productAttributeId === genderAttr.id ||
                ["gender"].includes(
                  a.productAttribute?.attributeName?.toLowerCase().trim() || ""
                )
            );
            if (hasG) {
              if ((hasG.attributeValue || "") !== gender) {
                pendingAttrUpdatesList.push({ id: hasG.id, attributeValue: gender });
              }
            } else {
              pendingAttrCreatesList.push({
                productVariantId: existingVariant.id,
                productAttributeId: genderAttr.id,
                userId: product.userId || userId,
                attributeValue: gender,
              });
            }
          }

          // 4. Update any dynamic attributes
          for (const dynCol of dynamicAttributeCols) {
            const val = String(row[dynCol.colIndex] || "").trim();
            if (!val) continue;

            let pAttr = prodAttrs.find(
              (a) =>
                a.attributeName.toLowerCase().trim() ===
                dynCol.headerName.toLowerCase().trim()
            );
            if (!pAttr) {
              pAttr = await prisma.productAttribute.create({
                data: {
                  productId: product.id,
                  userId: product.userId || userId,
                  attributeName: dynCol.headerName,
                },
              });
              prodAttrs.push(pAttr);
            }

            const hasAttr = varAttrs.find(
              (a) =>
                a.productAttributeId === pAttr.id ||
                a.productAttribute?.attributeName?.toLowerCase().trim() ===
                dynCol.headerName.toLowerCase().trim()
            );

            if (hasAttr) {
              if ((hasAttr.attributeValue || "") !== val) {
                pendingAttrUpdatesList.push({ id: hasAttr.id, attributeValue: val });
              }
            } else {
              pendingAttrCreatesList.push({
                productVariantId: existingVariant.id,
                productAttributeId: pAttr.id,
                userId: product.userId || userId,
                attributeValue: val,
              });
            }
          }

          // 5. Stage parent product summary updates only for changed fields
          stageProductChanges(product, {
            color,
            size,
            productName,
            productSku,
            masterSku,
            category,
            subCategory,
            brand,
            unit,
            gender,
            hsnCode,
            description,
            marketplace: variantUpdate ? marketplace : effectiveMarketplace,
            referenceParty,
            gstRate,
            cost,
            dealerRate,
            retailRate,
            mrp,
            openingStock,
            minStock,
            reorderStock,
            rackAddress,
            asin: variantUpdate ? undefined : asin,
            myntraSku: variantUpdate ? undefined : myntraSku,
            fsnCode: variantUpdate ? undefined : fsnCode,
            productPoints,
            isPaired,
            availability,
            isActive: variantUpdate ? null : isActive,
          });

          if (openingStock !== null) {
            pendingVariantStockUpdates.push({
              variantId: existingVariant.id,
              productId: product.id,
              openingStock,
              reorderStock,
              warehouseNames,
            });
          }
          updatedCount++;
        } else if (
          !hasExplicitVariantSkuCol &&
          (!explicitMaster || isUpdateUpload) &&
          (productBySkuMap.has(variantSku.toLowerCase()) ||
            productByMasterMap.has(variantSku.toLowerCase()) ||
            productByMasterMap.has(masterSku.toLowerCase()))
        ) {
          // Uploaded using SKU* (parent product SKU) without a Variant SKU column:
          // Update the parent product directly instead of creating bogus duplicate variants
          product =
            productBySkuMap.get(variantSku.toLowerCase()) ||
            productByMasterMap.get(variantSku.toLowerCase()) ||
            productByMasterMap.get(masterSku.toLowerCase());

          stageProductChanges(product, {
            color,
            size,
            productName,
            productSku: productSku || variantSku,
            masterSku: colIndexMasterSku !== -1 ? masterSku : "",
            category,
            subCategory,
            brand,
            unit,
            gender,
            hsnCode,
            description,
            marketplace: effectiveMarketplace,
            referenceParty,
            gstRate,
            cost,
            dealerRate,
            retailRate,
            mrp,
            openingStock,
            minStock,
            reorderStock,
            rackAddress,
            asin,
            myntraSku,
            fsnCode,
            productPoints,
            isPaired,
            availability,
            isActive,
          });
          updatedCount++;
          affectedProducts.set(product.id, product);
          if (openingStock !== null) {
            pendingProductStockUpdates.push({
              productId: product.id,
              openingStock,
              reorderStock,
              warehouseNames,
            });
            productsNeedingInventorySync.add(product.id);
          }
          if (category) uniqueOptionValues.category.add(category);
          if (brand) uniqueOptionValues.brand.add(brand);
          if (unit) uniqueOptionValues.unit.add(unit);
          if (gender) uniqueOptionValues.gender.add(gender);
          if (rackAddress) uniqueOptionValues.rackAddress.add(rackAddress);
          continue;
        } else {
          if (isUpdateUpload) {
            throw new Error(`Product or Variant SKU "${variantSku || masterSku}" not found.`);
          }
          // ==================================================================
          // VARIANT DOES NOT EXIST -> STAGE NEW PRODUCT & VARIANT FOR BULK CREATE
          // ==================================================================
          product =
            productByMasterMap.get(masterSku.toLowerCase()) ||
            (!explicitMaster && productBySkuMap.get(masterSku.toLowerCase())) ||
            (!explicitMaster && productSku && productBySkuMap.get(productSku.toLowerCase())) ||
            null;

          if (!product) {
            const newKey = masterSku.toLowerCase();
            const finalProductName = productName || masterSku || variantSku;
            const newProdData = {
              userId,
              productName: finalProductName,
              masterSku,
              sku: productSku || masterSku,
              category: category || "General",
              subCategory: subCategory || null,
              brand: brand || null,
              unit: unit || "Pcs",
              gender: gender || null,
              hsnCode: hsnCode || null,
              description: description || null,
              marketplace: effectiveMarketplace || "All",
              referenceParty: referenceParty || null,
              gstRate: gstRate,
              productCost: cost ?? openingRate ?? 0,
              dealerRate: dealerRate ?? 0,
              retailRate: retailRate ?? 0,
              mrp: mrp || null,
              openingStock: openingStock ?? 0,
              minimumStock: minStock ?? 0,
              reorderLevelStock: reorderStock ?? 0,
              productPoints: productPoints ?? 1,
              isPaired: isPaired ?? false,
              availability: availability || "Public",
              rackAddress: rackAddress || null,
              asin: asin || null,
              myntraSku: myntraSku || null,
              fsnCode: fsnCode || null,
              isActive: isActive !== null ? isActive : true,
              colors: color ? [color] : [],
              sizeList: size || null,
              ...(profile ? {
                ...parentFields(profile.parents.get(newKey)),
                colors: String(profile.parents.get(newKey).Colors || "").split(",").map(c => c.trim()).filter(Boolean),
                sizeList: String(profile.parents.get(newKey).Sizes || "").trim() || null,
                imageUrl: String(profile.parents.get(newKey)["Image URL"] || "").trim() || null,
              } : {}),
            };
            product = {
              _isNew: true,
              __newKey: newKey,
              id: null,
              ...newProdData,
              attributes: [],
            };
            pendingNewProductsMap.set(newKey, { data: newProdData, ref: product });
            if (warehouseNames.length > 0) {
              newProductWarehouseMap.set(newKey, {
                warehouseNames,
                openingStock: openingStock ?? 0,
                reorderStock: reorderStock ?? 10,
              });
            }
            if (product.masterSku) productByMasterMap.set(product.masterSku.toLowerCase().trim(), product);
            if (product.sku) productBySkuMap.set(product.sku.toLowerCase().trim(), product);
          } else if (product._isNew) {
            const np = pendingNewProductsMap.get(product.__newKey);
            if (np) {
              if (!profile && effectiveMarketplace) {
                const curMps = String(np.data.marketplace || "")
                  .split(",")
                  .map((s) => s.trim())
                  .filter((s) => s && s.toLowerCase() !== "all");
                for (const mp of effectiveMarketplace.split(",").map((s) => s.trim()).filter(Boolean)) {
                  if (mp.toLowerCase() !== "all" && !curMps.includes(mp)) {
                    curMps.push(mp);
                  }
                }
                if (curMps.length > 0) {
                  np.data.marketplace = curMps.join(", ");
                }
              }
              if (color && !np.data.colors.includes(color)) np.data.colors.push(color);
              if (size) {
                const szArr = np.data.sizeList
                  ? np.data.sizeList.split(",").map((s) => s.trim()).filter(Boolean)
                  : [];
                if (!szArr.includes(size)) {
                  szArr.push(size);
                  np.data.sizeList = szArr.join(", ");
                }
              }
            }
          } else {
            stageProductChanges(product, {
              color,
              size,
              productName,
              productSku,
              masterSku,
              category,
              subCategory,
              brand,
              unit,
              gender,
              hsnCode,
              description,
              marketplace,
              referenceParty,
              gstRate,
              cost,
              dealerRate,
              retailRate,
              mrp,
              openingStock,
              minStock,
              reorderStock,
              rackAddress,
              asin,
              myntraSku,
              fsnCode,
              productPoints,
              isPaired,
              availability,
              isActive,
            });
          }

          if (!Array.isArray(product.attributes)) {
            product.attributes = [];
          }

          // Collect desired attributes for this new variant (created in bulk after loop)
          const attrEntries = [];
          if (color) attrEntries.push({ attrName: "Colour", matchNames: ["colour", "color"], val: color });
          if (size) attrEntries.push({ attrName: "Size", matchNames: ["size"], val: size });
          if (gender) attrEntries.push({ attrName: "Gender", matchNames: ["gender"], val: gender });
          for (const dynCol of dynamicAttributeCols) {
            const val = String(row[dynCol.colIndex] || "").trim();
            if (val) {
              attrEntries.push({
                attrName: dynCol.headerName,
                matchNames: [dynCol.headerName.toLowerCase().trim()],
                val,
              });
            }
          }

          for (const entry of attrEntries) {
            const existingAttr = product.attributes.find((a) =>
              entry.matchNames.includes(a.attributeName.toLowerCase().trim())
            );
            if (!existingAttr) {
              const pKey = product._isNew ? `new:${product.__newKey}` : `id:${product.id}`;
              const attrKey = `${pKey}::${entry.attrName.toLowerCase()}`;
              if (!pendingProductAttrsToCreate.has(attrKey)) {
                pendingProductAttrsToCreate.set(attrKey, {
                  productRef: product,
                  attributeName: entry.attrName,
                });
              }
            }
          }

          if (variantSku) {
            pendingNewVariantsList.push({
              productRef: product,
              variantSku,
              asin: asin || null,
              myntraSku: myntraSku || null,
              fsnCode: fsnCode || null,
              rackAddress: rackAddress || null,
              attrEntries,
              ...(profile ? { cost: cost ?? 0, mrp: Number(mrp) || 0, isActive: isActive ?? true } : {}),
            });
          }

          importedCount++;
        }

        // Stage ASIN, Myntra SKU & FSN Code to their respective import tables for bulk sync after loop
        if (asin && asin.trim()) {
          pendingAsinImports.set(asin.trim().toLowerCase(), {
            asin: asin.trim(),
            sku: variantSku || masterSku,
            rackAddress: rackAddress || null,
            generateBarcode: "No",
          });
        }
        if (myntraSku && myntraSku.trim()) {
          pendingMyntraImports.set(myntraSku.trim().toLowerCase(), {
            myntraSku: myntraSku.trim(),
            sellerSku: variantSku || masterSku,
            rackAddress: rackAddress || null,
            generateBarcode: "No",
          });
        }
        if (fsnCode && fsnCode.trim()) {
          pendingFlipkartImports.set(fsnCode.trim().toLowerCase(), {
            fsn: fsnCode.trim(),
            sku: variantSku || masterSku,
            rackAddress: rackAddress || null,
          });
        }

        // Stage deduplicated dropdown options & inventory sync after loop
        if (!existingVariant) {
          if (product._isNew) {
            newProductKeysNeedingSync.add(product.__newKey);
          } else if (product.id) {
            productsNeedingInventorySync.add(product.id);
          }
        } else if (colIndexOpeningStock !== -1 && openingStock !== null && openingStock !== product.openingStock) {
          productsNeedingInventorySync.add(product.id);
        }
        if (category) uniqueOptionValues.category.add(category);
        if (brand) uniqueOptionValues.brand.add(brand);
        if (unit) uniqueOptionValues.unit.add(unit);
        if (gender) uniqueOptionValues.gender.add(gender);
        if (rackAddress) uniqueOptionValues.rackAddress.add(rackAddress);

        if (!product._isNew && product.id) {
          affectedProducts.set(product.id, product);
        }
      } catch (rowErr) {
        errors.push({ row: rowNum + 1, variantSku, error: rowErr.message });
      }
      }
    }

    const afterLoopMs = Date.now();

    // Step 1: Bulk-create any brand-new parent products and resolve their DB IDs
    if (pendingNewProductsMap.size > 0) {
      const newProductPayloads = Array.from(pendingNewProductsMap.values()).map((entry) => entry.data);
      await prisma.product.createMany({
        data: newProductPayloads,
        skipDuplicates: true,
      });
      const createdProds = await prisma.product.findMany({
        where: {
          userId,
          masterSku: { in: newProductPayloads.map((p) => p.masterSku) },
        },
        include: { attributes: true },
      });
      for (const cp of createdProds) {
        const entry = pendingNewProductsMap.get(cp.masterSku.toLowerCase());
        if (entry) {
          entry.ref.id = cp.id;
          entry.ref.attributes = cp.attributes || [];
          entry.ref._isNew = false;
        }
        affectedProducts.set(cp.id, cp);
        if (newProductKeysNeedingSync.has(cp.masterSku.toLowerCase())) {
          productsNeedingInventorySync.add(cp.id);
        }
      }
    }

    // Step 2: Bulk-create any missing ProductAttribute records and refresh attribute IDs
    if (pendingProductAttrsToCreate.size > 0) {
      const attrCreateData = [];
      const attrProductIds = new Set();
      for (const item of pendingProductAttrsToCreate.values()) {
        if (item.productRef?.id) {
          attrCreateData.push({
            productId: item.productRef.id,
            userId,
            attributeName: item.attributeName,
          });
          attrProductIds.add(item.productRef.id);
        }
      }
      if (attrCreateData.length > 0) {
        await prisma.productAttribute.createMany({
          data: attrCreateData,
          skipDuplicates: true,
        });
        const refreshedAttrs = await prisma.productAttribute.findMany({
          where: { productId: { in: Array.from(attrProductIds) } },
        });
        const attrsByProd = new Map();
        for (const a of refreshedAttrs) {
          if (!attrsByProd.has(a.productId)) attrsByProd.set(a.productId, []);
          attrsByProd.get(a.productId).push(a);
        }
        for (const item of pendingProductAttrsToCreate.values()) {
          if (item.productRef?.id && attrsByProd.has(item.productRef.id)) {
            item.productRef.attributes = attrsByProd.get(item.productRef.id);
          }
        }
      }
    }

    // Step 3: Bulk-create all new ProductVariant records & stage their attributes
    if (pendingNewVariantsList.length > 0) {
      const variantCreatePayloads = pendingNewVariantsList
        .filter((v) => v.productRef?.id)
        .map((v) => ({
          productId: v.productRef.id,
          userId,
          variantSku: v.variantSku,
          asin: v.asin,
          myntraSku: v.myntraSku,
          fsnCode: v.fsnCode,
          rackAddress: v.rackAddress,
          isActive: v.isActive ?? true,
          ...(profile ? { cost: v.cost, mrp: v.mrp } : {}),
        }));
      if (variantCreatePayloads.length > 0) {
        await prisma.productVariant.createMany({
          data: variantCreatePayloads,
          skipDuplicates: true,
        });
        const createdVariants = await prisma.productVariant.findMany({
          where: {
            productId: { in: Array.from(new Set(variantCreatePayloads.map((v) => v.productId))) },
            variantSku: { in: variantCreatePayloads.map((v) => v.variantSku) },
          },
          select: { id: true, productId: true, variantSku: true },
        });
        const createdVarMap = new Map();
        for (const cv of createdVariants) {
          createdVarMap.set(`${cv.productId}::${cv.variantSku.toLowerCase()}`, cv.id);
        }
        for (const nv of pendingNewVariantsList) {
          const pId = nv.productRef?.id;
          if (!pId) continue;
          const cvId = createdVarMap.get(`${pId}::${nv.variantSku.toLowerCase()}`);
          if (!cvId) continue;
          for (const entry of nv.attrEntries) {
            const matchedAttr = (nv.productRef.attributes || []).find((a) =>
              entry.matchNames.includes(a.attributeName.toLowerCase().trim())
            );
            if (matchedAttr) {
              pendingAttrCreatesList.push({
                productVariantId: cvId,
                productAttributeId: matchedAttr.id,
                userId,
                attributeValue: entry.val,
              });
            }
          }
        }
      }
    }

    // Flush variant updates in ONE single PostgreSQL bulk UPDATE
    if (pendingVariantUpdatesList.length > 0) {
      const ids = pendingVariantUpdatesList.map((u) => u.id);
      const asins = pendingVariantUpdatesList.map((u) => u.asin);
      const myntraSkus = pendingVariantUpdatesList.map((u) => u.myntraSku);
      const fsnCodes = pendingVariantUpdatesList.map((u) => u.fsnCode);
      const rackAddresses = pendingVariantUpdatesList.map((u) => u.rackAddress);
      const isActives = pendingVariantUpdatesList.map((u) => u.isActive);

      await prisma.$executeRaw`
        UPDATE "ProductVariant" AS pv
        SET
          "asin" = COALESCE(v.asin, pv."asin"),
          "myntraSku" = COALESCE(v.myntra_sku, pv."myntraSku"),
          "fsnCode" = COALESCE(v.fsn_code, pv."fsnCode"),
          "rackAddress" = COALESCE(v.rack_address, pv."rackAddress"),
          "isActive" = COALESCE(v.is_active, pv."isActive"),
          "updatedAt" = NOW()
        FROM unnest(
          ${ids}::text[],
          ${asins}::text[],
          ${myntraSkus}::text[],
          ${fsnCodes}::text[],
          ${rackAddresses}::text[],
          ${isActives}::boolean[]
        ) AS v(id, asin, myntra_sku, fsn_code, rack_address, is_active)
        WHERE pv."id" = v.id
      `;
    }

    // Flush attribute updates & creates in single bulk SQL calls
    if (pendingAttrUpdatesList.length > 0) {
      const attrIds = pendingAttrUpdatesList.map((a) => a.id);
      const attrVals = pendingAttrUpdatesList.map((a) => a.attributeValue);
      await prisma.$executeRaw`
        UPDATE "ProductVariantAttribute" AS pva
        SET "attributeValue" = v.val
        FROM unnest(${attrIds}::text[], ${attrVals}::text[]) AS v(id, val)
        WHERE pva."id" = v.id
      `;
    }
    if (pendingAttrCreatesList.length > 0) {
      await prisma.productVariantAttribute.createMany({
        data: pendingAttrCreatesList,
        skipDuplicates: true,
      });
    }

    // Flush parent product updates in ONE bulk PostgreSQL UPDATE
    await flushBulkProductUpdates(pendingProductUpdates);

    // Flush ASIN imports in bulk (1 findMany + 1 bulk UPDATE + 1 createMany)
    if (pendingAsinImports.size > 0) {
      try {
        const existingAsins = await prisma.asinImport.findMany({
          where: { userId },
          select: { id: true, asin: true, sku: true, rackAddress: true },
        });
        const existingAsinMap = new Map();
        for (const row of existingAsins) {
          if (row.asin) existingAsinMap.set(row.asin.trim().toLowerCase(), row);
        }

        const asinUpdateIds = [];
        const asinUpdateSkus = [];
        const asinUpdateRacks = [];
        const asinCreateRows = [];

        for (const [key, item] of pendingAsinImports.entries()) {
          const ex = existingAsinMap.get(key);
          if (ex) {
            const nextSku = item.sku || ex.sku || "";
            const nextRack = item.rackAddress !== null ? item.rackAddress : ex.rackAddress;
            if (nextSku !== (ex.sku || "") || (nextRack ?? null) !== (ex.rackAddress ?? null)) {
              asinUpdateIds.push(ex.id);
              asinUpdateSkus.push(nextSku);
              asinUpdateRacks.push(nextRack ?? null);
            }
          } else {
            asinCreateRows.push({
              userId,
              asin: item.asin,
              sku: item.sku || item.asin,
              rackAddress: item.rackAddress || null,
              generateBarcode: item.generateBarcode || "No",
            });
          }
        }

        if (asinUpdateIds.length > 0) {
          await prisma.$executeRaw`
            UPDATE "AsinImport" AS ai
            SET
              "sku" = v.sku,
              "rackAddress" = v.rack_address,
              "updatedAt" = NOW()
            FROM unnest(${asinUpdateIds}::text[], ${asinUpdateSkus}::text[], ${asinUpdateRacks}::text[]) AS v(id, sku, rack_address)
            WHERE ai."id" = v.id
          `;
        }
        if (asinCreateRows.length > 0) {
          await prisma.asinImport.createMany({
            data: asinCreateRows,
            skipDuplicates: true,
          });
        }
      } catch (asinErr) {
        console.error("Failed to bulk sync imported ASINs to AsinImport:", asinErr);
      }
    }

    // Flush Myntra imports in bulk (1 findMany + 1 bulk UPDATE + 1 createMany)
    if (pendingMyntraImports.size > 0) {
      try {
        const existingMyntras = await prisma.myntraImport.findMany({
          where: { userId },
          select: { id: true, myntraSku: true, sellerSku: true, rackAddress: true },
        });
        const existingMyntraMap = new Map();
        for (const row of existingMyntras) {
          if (row.myntraSku) existingMyntraMap.set(row.myntraSku.trim().toLowerCase(), row);
        }

        const myntraUpdateIds = [];
        const myntraUpdateSkus = [];
        const myntraUpdateRacks = [];
        const myntraCreateRows = [];

        for (const [key, item] of pendingMyntraImports.entries()) {
          const ex = existingMyntraMap.get(key);
          if (ex) {
            const nextSellerSku = item.sellerSku || ex.sellerSku || "";
            const nextRack = item.rackAddress !== null ? item.rackAddress : ex.rackAddress;
            if (nextSellerSku !== (ex.sellerSku || "") || (nextRack ?? null) !== (ex.rackAddress ?? null)) {
              myntraUpdateIds.push(ex.id);
              myntraUpdateSkus.push(nextSellerSku);
              myntraUpdateRacks.push(nextRack ?? null);
            }
          } else {
            myntraCreateRows.push({
              userId,
              myntraSku: item.myntraSku,
              sellerSku: item.sellerSku || item.myntraSku,
              rackAddress: item.rackAddress || null,
              generateBarcode: item.generateBarcode || "No",
            });
          }
        }

        if (myntraUpdateIds.length > 0) {
          await prisma.$executeRaw`
            UPDATE "MyntraImport" AS mi
            SET
              "sellerSku" = v.seller_sku,
              "rackAddress" = v.rack_address,
              "updatedAt" = NOW()
            FROM unnest(${myntraUpdateIds}::text[], ${myntraUpdateSkus}::text[], ${myntraUpdateRacks}::text[]) AS v(id, seller_sku, rack_address)
            WHERE mi."id" = v.id
          `;
        }
        if (myntraCreateRows.length > 0) {
          await prisma.myntraImport.createMany({
            data: myntraCreateRows,
            skipDuplicates: true,
          });
        }
      } catch (myntraErr) {
        console.error("Failed to bulk sync imported Myntra SKUs to MyntraImport:", myntraErr);
      }
    }

    // Flush Flipkart imports in bulk (1 findMany + 1 bulk UPDATE + 1 createMany)
    if (pendingFlipkartImports.size > 0) {
      try {
        const existingFlipkarts = await prisma.flipkartImport.findMany({
          where: { userId },
          select: { id: true, fsn: true, sku: true, rackAddress: true },
        });
        const existingFlipkartMap = new Map();
        for (const row of existingFlipkarts) {
          if (row.fsn) existingFlipkartMap.set(row.fsn.trim().toLowerCase(), row);
        }

        const fkUpdateIds = [];
        const fkUpdateSkus = [];
        const fkUpdateRacks = [];
        const fkCreateRows = [];

        for (const [key, item] of pendingFlipkartImports.entries()) {
          const ex = existingFlipkartMap.get(key);
          if (ex) {
            const nextSku = item.sku || ex.sku || "";
            const nextRack = item.rackAddress !== null ? item.rackAddress : ex.rackAddress;
            if (nextSku !== (ex.sku || "") || (nextRack ?? null) !== (ex.rackAddress ?? null)) {
              fkUpdateIds.push(ex.id);
              fkUpdateSkus.push(nextSku);
              fkUpdateRacks.push(nextRack ?? null);
            }
          } else {
            fkCreateRows.push({
              userId,
              fsn: item.fsn,
              sku: item.sku || item.fsn,
              rackAddress: item.rackAddress || null,
            });
          }
        }

        if (fkUpdateIds.length > 0) {
          await prisma.$executeRaw`
            UPDATE "FlipkartImport" AS fi
            SET
              "sku" = v.sku,
              "rackAddress" = v.rack_address,
              "updatedAt" = NOW()
            FROM unnest(${fkUpdateIds}::text[], ${fkUpdateSkus}::text[], ${fkUpdateRacks}::text[]) AS v(id, sku, rack_address)
            WHERE fi."id" = v.id
          `;
        }
        if (fkCreateRows.length > 0) {
          await prisma.flipkartImport.createMany({
            data: fkCreateRows,
            skipDuplicates: true,
          });
        }
      } catch (fkErr) {
        console.error("Failed to bulk sync imported FSNs to FlipkartImport:", fkErr);
      }
    }

    await applyBarcodeUpdates(prisma, userId, barcodes);
    // Flush only genuinely new dropdown options
    const afterDbFlushMs = Date.now();
    await flushNewDropdownOptions(uniqueOptionValues);
    const afterDropdownMs = Date.now();

    if (
      newProductWarehouseMap.size > 0 ||
      pendingVariantStockUpdates.length > 0 ||
      pendingProductStockUpdates.length > 0 ||
      productsNeedingInventorySync.size > 0
    ) {
      const userWarehouses = await prisma.warehouse.findMany({ where: { userId } });
      const resolveWhIds = (whNames) => {
        if (!whNames || whNames.length === 0) return [];
        const matched = [];
        for (const name of whNames) {
          const lower = name.toLowerCase();
          const wh = userWarehouses.find(
            (w) =>
              String(w.warehouseName || "").trim().toLowerCase() === lower ||
              String(w.warehouseCode || "").trim().toLowerCase() === lower ||
              String(w.id || "").trim().toLowerCase() === lower
          );
          if (wh) matched.push(wh.id);
        }
        return matched;
      };

      // Custom warehouse scoping for newly created products specifying Warehouse(s)
      for (const [newKey, whInfo] of newProductWarehouseMap.entries()) {
        const entry = pendingNewProductsMap.get(newKey);
        const prodId = entry?.ref?.id;
        if (!prodId) continue;
        const targetWhIds = resolveWhIds(whInfo.warehouseNames);
        if (targetWhIds.length > 0) {
          const allocs = targetWhIds.map((warehouseId) => ({
            warehouseId,
            openingStock: whInfo.openingStock,
            reorderLevelStock: whInfo.reorderStock,
          }));
          await syncProductInventoryService(prodId, userId, prisma, allocs);
          productsNeedingInventorySync.delete(prodId);
        }
      }

      // Direct ProductInventory updates when Opening Stock / Warehouse updated on existing variants or products
      const stockTargets = [];
      for (const pv of pendingVariantStockUpdates) {
        stockTargets.push({ variantIds: [pv.variantId], openingStock: pv.openingStock, warehouseNames: pv.warehouseNames });
        productsNeedingInventorySync.delete(pv.productId);
      }
      if (pendingProductStockUpdates.length > 0) {
        const pVariants = await prisma.productVariant.findMany({
          where: { productId: { in: pendingProductStockUpdates.map((p) => p.productId) } },
          select: { id: true, productId: true },
        });
        const varsByProd = new Map();
        for (const v of pVariants) {
          if (!varsByProd.has(v.productId)) varsByProd.set(v.productId, []);
          varsByProd.get(v.productId).push(v.id);
        }
        for (const pp of pendingProductStockUpdates) {
          const vIds = varsByProd.get(pp.productId) || [];
          if (vIds.length > 0) {
            stockTargets.push({ variantIds: vIds, openingStock: pp.openingStock, warehouseNames: pp.warehouseNames });
            productsNeedingInventorySync.delete(pp.productId);
          }
        }
      }
      for (const tgt of stockTargets) {
        const targetWhIds = resolveWhIds(tgt.warehouseNames);
        if (targetWhIds.length > 0) {
          for (const vId of tgt.variantIds) {
            for (const whId of targetWhIds) {
              const existingInv = await prisma.productInventory.findUnique({
                where: { productVariantId_warehouseId: { productVariantId: vId, warehouseId: whId } },
              });
              if (existingInv) {
                await prisma.productInventory.update({
                  where: { id: existingInv.id },
                  data: { availableStock: tgt.openingStock },
                });
                await prisma.$executeRawUnsafe(
                  `UPDATE "ProductInventory" SET "totalStock" = $1 WHERE "id" = $2`,
                  tgt.openingStock,
                  existingInv.id
                );
              } else {
                const createdInv = await prisma.productInventory.create({
                  data: {
                    productVariantId: vId,
                    warehouseId: whId,
                    userId,
                    availableStock: tgt.openingStock,
                    reservedStock: 0,
                    incomingStock: 0,
                    damagedStock: 0,
                    reorderLevel: 10,
                  },
                });
                await prisma.$executeRawUnsafe(
                  `UPDATE "ProductInventory" SET "totalStock" = $1 WHERE "id" = $2`,
                  tgt.openingStock,
                  createdInv.id
                );
              }
            }
          }
        } else {
          await prisma.productInventory.updateMany({
            where: { userId, productVariantId: { in: tgt.variantIds } },
            data: { availableStock: tgt.openingStock },
          });
          await prisma.$executeRaw`
            UPDATE "ProductInventory"
            SET "totalStock" = ${tgt.openingStock}
            WHERE "userId" = ${userId} AND "productVariantId" = ANY(${tgt.variantIds}::text[])
          `;
        }
      }

      if (productsNeedingInventorySync.size > 0) {
        await syncManyProductsInventoryService(
          Array.from(productsNeedingInventorySync),
          userId
        );
      }
    }
    const afterInvSyncMs = Date.now();

    const timings = {
      parseMs: afterParseMs - serviceStartMs,
      prefetchMs: afterPrefetchMs - afterParseMs,
      loopMs: afterLoopMs - afterPrefetchMs,
      dbBulkWriteMs: afterDbFlushMs - afterLoopMs,
      dropdownMs: afterDropdownMs - afterDbFlushMs,
      inventorySyncMs: afterInvSyncMs - afterDropdownMs,
      totalMs: afterInvSyncMs - serviceStartMs,
      rows: rows.length - dataStartRow,
      updatedCount,
      importedCount,
      variantBulkCount: pendingVariantUpdatesList.length,
      productUpdateCount: pendingProductUpdates.size,
      asinSyncCount: pendingAsinImports.size,
      invSyncCount: productsNeedingInventorySync.size,
    };

    console.log("[importProductsFromExcel]", timings);

    const allProducts = Array.from(affectedProducts.values());

    let message = "";
    if ((profile || createProducts) && allProducts.length > 0) {
      message = `Processed ${allProducts.length} product(s). ${pendingNewVariantsList.length} new variant(s), ${updatedCount} updated record(s).`;
      if (errors.length) message += ` ${errors.length} row error(s): ${errors[0].error}`;
    } else if (importedCount > 0 && updatedCount > 0) {
      message = `Successfully imported ${importedCount} new variant(s) and updated ${updatedCount} existing variant(s) across ${allProducts.length} product(s).`;
    } else if (importedCount > 0) {
      message = `Successfully imported ${importedCount} new variant(s) across ${allProducts.length} product(s).`;
    } else if (updatedCount > 0) {
      message = `Successfully updated ${updatedCount} record(s) across ${allProducts.length} product(s).`;
    } else if (errors.length > 0) {
      message = `Failed to process rows: ${errors[0]?.error || "Invalid file data"}`;
    } else {
      message = "No variant records were processed.";
    }

    return {
      importedCount,
      updatedCount,
      totalProcessed: importedCount + updatedCount,
      products: allProducts,
      errors,
      message,
      timings,
    };
  }

  // --------------------------------------------------------------------------
  // BRANCH B: Classic Product Sheet Format (Creates or updates products)
  // --------------------------------------------------------------------------
  const branchBStartMs = Date.now();
  const existingProductsBranchB = await prisma.product.findMany({ where: { userId } });
  const branchBByMasterMap = new Map();
  const branchBBySkuMap = new Map();
  for (const p of existingProductsBranchB) {
    if (p.masterSku) branchBByMasterMap.set(p.masterSku.toLowerCase().trim(), p);
    if (p.sku) branchBBySkuMap.set(p.sku.toLowerCase().trim(), p);
  }
  const branchBPendingUpdates = new Map();
  const branchBRackSync = new Map();
  const branchBNewProductsMap = new Map();
  const branchBUniqueOptions = {
    category: new Set(),
    brand: new Set(),
    unit: new Set(),
    gender: new Set(),
    rackAddress: new Set(),
  };

  const updatedProducts = [];
  const dataStartRow = headerRowIndex + 1;
  const isProfileUpdate = isUpdateUpload || colIndexBarcode >= 0 ||
    headerRow.some(cell => String(cell).trim() === "Variant SKU (Reference)");
  const productBarcodes = barcodeUpdates(rows, dataStartRow, colIndexMasterSku, colIndexBarcode,
    branchBByMasterMap, new Set(), "Master SKU");
  const seenMasters = new Set();

  for (let rowNum = dataStartRow; rowNum < rows.length; rowNum++) {
    const row = rows[rowNum];
    if (!Array.isArray(row) || row.length === 0) continue;

    const masterSkuRaw = colIndexMasterSku !== -1 ? row[colIndexMasterSku] : "";
    const productNameRaw = colIndexProductName !== -1 ? row[colIndexProductName] : "";
    const masterSku = String(masterSkuRaw || (isProfileUpdate ? "" : productNameRaw) || "").trim();
    if (isProfileUpdate) {
      const key = masterSku.toLowerCase();
      if (!branchBByMasterMap.has(key) || seenMasters.has(key)) {
        throw new Error(`Row ${rowNum + 1}: use one row per existing Master SKU.`);
      }
      seenMasters.add(key);
    }

    if (!masterSku) continue;

    const categoryRaw = colIndexCategory !== -1 ? row[colIndexCategory] : "";
    const subCategoryRaw = colIndexSubCategory !== -1 ? row[colIndexSubCategory] : "";
    const brandRaw = colIndexBrand !== -1 ? row[colIndexBrand] : "";
    const unitRaw = colIndexUnit !== -1 ? row[colIndexUnit] : "";
    const genderRaw = colIndexGender !== -1 ? row[colIndexGender] : "";
    const hsnRaw = colIndexHsnCode !== -1 ? row[colIndexHsnCode] : "";
    const descRaw = colIndexDescription !== -1 ? row[colIndexDescription] : "";
    const marketplaceRaw = colIndexMarketplace !== -1 ? row[colIndexMarketplace] : "";
    const refPartyRaw = colIndexReferenceParty !== -1 ? row[colIndexReferenceParty] : "";
    const gstRaw = colIndexGstRate !== -1 ? row[colIndexGstRate] : null;
    const costRaw = colIndexCost !== -1 ? row[colIndexCost] : null;
    const dealerRateRaw = colIndexDealerRate !== -1 ? row[colIndexDealerRate] : null;
    const retailRateRaw = colIndexRetailRate !== -1 ? row[colIndexRetailRate] : null;
    const mrpRaw = colIndexMrp !== -1 ? row[colIndexMrp] : "";
    const openingStockRaw = colIndexOpeningStock !== -1 ? row[colIndexOpeningStock] : null;
    const minStockRaw = colIndexMinStock !== -1 ? row[colIndexMinStock] : null;
    const reorderStockRaw = colIndexReorderStock !== -1 ? row[colIndexReorderStock] : null;
    const activeRaw = colIndexActive !== -1 ? String(row[colIndexActive] || "").trim().toLowerCase() : "";
    const rackRaw = colIndexRack !== -1 ? row[colIndexRack] : "";
    const asinRaw = colIndexAsin !== -1 ? row[colIndexAsin] : "";
    const myntraSkuRaw = colIndexMyntraSku !== -1 ? row[colIndexMyntraSku] : "";
    const fsnCodeRaw = colIndexFsnCode !== -1 ? row[colIndexFsnCode] : "";

    try {
      const existingProduct =
        branchBByMasterMap.get(masterSku.toLowerCase()) ||
        (!masterSkuRaw && branchBBySkuMap.get(masterSku.toLowerCase())) ||
        null;

      if (!existingProduct) {
        if (isUpdateUpload) {
          throw new Error(`Product Master SKU "${masterSku}" not found.`);
        }
        const masterKey = masterSku.toLowerCase();
        if (!branchBNewProductsMap.has(masterKey)) {
          const newProdData = {
            userId,
            productName: productNameRaw ? String(productNameRaw).trim() : masterSku,
            masterSku,
            sku: masterSku,
            category: categoryRaw ? String(categoryRaw).trim() : "General",
            subCategory: subCategoryRaw ? String(subCategoryRaw).trim() : null,
            brand: brandRaw ? String(brandRaw).trim() : null,
            unit: unitRaw ? String(unitRaw).trim() : "Pcs",
            gender: genderRaw ? String(genderRaw).trim() : null,
            hsnCode: hsnRaw ? String(hsnRaw).trim() : null,
            description: descRaw ? String(descRaw).trim() : null,
            marketplace: marketplaceRaw ? String(marketplaceRaw).trim() : "All",
            referenceParty: refPartyRaw ? String(refPartyRaw).trim() : null,
            gstRate: gstRaw !== null && gstRaw !== "" ? parseFloat(gstRaw) || null : null,
            productCost: costRaw !== null && costRaw !== "" ? parseFloat(costRaw) || 0 : 0,
            dealerRate: dealerRateRaw !== null && dealerRateRaw !== "" ? parseFloat(dealerRateRaw) || 0 : 0,
            retailRate: retailRateRaw !== null && retailRateRaw !== "" ? parseFloat(retailRateRaw) || 0 : 0,
            mrp: mrpRaw ? String(mrpRaw).trim() : null,
            openingStock: openingStockRaw !== null && openingStockRaw !== "" ? parseInt(openingStockRaw, 10) || 0 : 0,
            minimumStock: minStockRaw !== null && minStockRaw !== "" ? parseInt(minStockRaw, 10) || 0 : 0,
            reorderLevelStock: reorderStockRaw !== null && reorderStockRaw !== "" ? parseInt(reorderStockRaw, 10) || 0 : 0,
            rackAddress: rackRaw ? String(rackRaw).trim() : null,
            asin: asinRaw ? String(asinRaw).trim() : null,
            myntraSku: myntraSkuRaw ? String(myntraSkuRaw).trim() : null,
            fsnCode: fsnCodeRaw ? String(fsnCodeRaw).trim() : null,
            isActive: activeRaw ? ["yes", "true", "1", "active"].includes(activeRaw) : true,
          };
          branchBNewProductsMap.set(masterKey, newProdData);
          if (newProdData.category) branchBUniqueOptions.category.add(newProdData.category);
          if (newProdData.brand) branchBUniqueOptions.brand.add(newProdData.brand);
          if (newProdData.unit) branchBUniqueOptions.unit.add(newProdData.unit);
          if (newProdData.rackAddress) branchBUniqueOptions.rackAddress.add(newProdData.rackAddress);
          importedCount++;
        }
      } else {
        const updateData = {};
        if (productNameRaw && String(productNameRaw).trim() !== (existingProduct.productName || "")) {
          updateData.productName = String(productNameRaw).trim();
        }
        const trimmedRack = rackRaw ? String(rackRaw).trim() : "";
        if (trimmedRack) {
          branchBRackSync.set(existingProduct.id, trimmedRack);
        }
        if (trimmedRack && trimmedRack !== (existingProduct.rackAddress || "")) {
          updateData.rackAddress = trimmedRack;
          branchBUniqueOptions.rackAddress.add(updateData.rackAddress);
        }
        if (asinRaw && String(asinRaw).trim() !== (existingProduct.asin || "")) updateData.asin = String(asinRaw).trim();
        if (myntraSkuRaw && String(myntraSkuRaw).trim() !== (existingProduct.myntraSku || "")) updateData.myntraSku = String(myntraSkuRaw).trim();
        if (fsnCodeRaw && String(fsnCodeRaw).trim() !== (existingProduct.fsnCode || "")) updateData.fsnCode = String(fsnCodeRaw).trim();
        if (categoryRaw && String(categoryRaw).trim() !== (existingProduct.category || "")) {
          updateData.category = String(categoryRaw).trim();
          branchBUniqueOptions.category.add(updateData.category);
        }
        if (brandRaw && String(brandRaw).trim() !== (existingProduct.brand || "")) {
          updateData.brand = String(brandRaw).trim();
          branchBUniqueOptions.brand.add(updateData.brand);
        }
        if (unitRaw && String(unitRaw).trim() !== (existingProduct.unit || "")) {
          updateData.unit = String(unitRaw).trim();
          branchBUniqueOptions.unit.add(updateData.unit);
        }

        const list = index => String(row[index] ?? "").split(",").map(s => s.trim()).filter(Boolean);
        const colors = isProfileUpdate ? list(colIndexColor) : [];
        const sizes = isProfileUpdate ? list(colIndexSize) : [];
        const colorsChanged = colors.length > 0 && colors.join(",") !== existingProduct.colors?.join(",");
        const sizesChanged = sizes.length > 0 && sizes.join(",") !== String(existingProduct.sizeList || "").replace(/\s*,\s*/g, ",");
        if (isProfileUpdate) {
          const textFields = {
            subCategory: subCategoryRaw, gender: genderRaw, hsnCode: hsnRaw, description: descRaw,
            marketplace: marketplaceRaw, referenceParty: refPartyRaw, availability: row[colIndexAvailability],
          };
          for (const [key, raw] of Object.entries(textFields)) {
            const value = String(raw ?? "").trim();
            if (value && value !== existingProduct[key]) updateData[key] = value;
          }
          for (const [key, raw] of Object.entries({ gstRate: gstRaw, productPoints: row[colIndexProductPoints] })) {
            if (String(raw ?? "").trim() && Number.isFinite(Number(raw)) && Number(raw) !== existingProduct[key]) updateData[key] = Number(raw);
          }
          for (const [key, raw] of Object.entries({ isActive: activeRaw, isPaired: row[colIndexIsPaired] })) {
            const value = String(raw ?? "").trim().toLowerCase();
            if (!["yes", "no", "true", "false", "1", "0", "active", "inactive"].includes(value)) continue;
            const flag = ["yes", "true", "1", "active"].includes(value);
            if (flag !== existingProduct[key]) updateData[key] = flag;
          }
        }
        const fieldsChanged = Object.keys(updateData).length > 0 || colorsChanged || sizesChanged;
        if (fieldsChanged) {
          branchBPendingUpdates.set(existingProduct.id, {
            colors, sizes, colorsChanged, sizesChanged,
            data: updateData,
          });
        }
        if (fieldsChanged || productBarcodes.has(existingProduct.id)) {
          updatedProducts.push(existingProduct);
          updatedCount++;
        }
      }
    } catch (err) {
      errors.push({ row: rowNum + 1, error: err.message });
    }
  }

  if (branchBNewProductsMap.size > 0) {
    const newPayloads = Array.from(branchBNewProductsMap.values());
    await prisma.product.createMany({
      data: newPayloads,
      skipDuplicates: true,
    });
    const createdProds = await prisma.product.findMany({
      where: {
        userId,
        masterSku: { in: newPayloads.map((p) => p.masterSku) },
      },
    });
    updatedProducts.push(...createdProds);
  }

  await Promise.all([
    flushBulkProductUpdates(branchBPendingUpdates),
    flushNewDropdownOptions(branchBUniqueOptions),
  ]);
  const rackSyncEntries = Array.from(branchBRackSync.entries());
  if (rackSyncEntries.length > 0 && typeof prisma.$executeRaw === "function") {
    const rProdIds = rackSyncEntries.map(([id]) => id);
    const rAddrs = rackSyncEntries.map(([, addr]) => addr);
    await prisma.$executeRaw`
      UPDATE "ProductVariant" AS pv
      SET "rackAddress" = v.rack_address, "updatedAt" = NOW()
      FROM unnest(${rProdIds}::text[], ${rAddrs}::text[]) AS v(product_id, rack_address)
      WHERE pv."productId" = v.product_id AND pv."userId" = ${userId}
    `;
  }
  await applyBarcodeUpdates(prisma, userId, productBarcodes, "product");
  console.log(
    `[importProductsFromExcel:BranchB] rows=${rows.length - dataStartRow}, updated=${updatedCount}, imported=${importedCount}, elapsed=${Date.now() - branchBStartMs}ms`
  );

  let message = "";
  if (importedCount > 0 && updatedCount > 0) {
    message = `Successfully imported ${importedCount} new product(s) and updated ${updatedCount} existing product(s).`;
  } else if (importedCount > 0) {
    message = `Successfully imported ${importedCount} new product(s).`;
  } else if (updatedCount > 0) {
    message = `Successfully updated ${updatedCount} existing product(s).`;
  } else if (errors.length > 0) {
    message = `Failed to process rows: ${errors[0]?.error || "Invalid file data"}`;
  } else {
    message = "No records were processed.";
  }

  return {
    importedCount,
    updatedCount,
    totalProcessed: importedCount + updatedCount,
    products: updatedProducts,
    errors,
    message,
  };
};



export const autoPersistProductOptions = async (userId, data) => {
  try {
    const promises = [];
    if (data.category && typeof data.category === "string" && data.category.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "category", value: data.category.trim() }));
    }
    if (data.subCategory && typeof data.subCategory === "string" && data.subCategory.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "subcategory", value: data.subCategory.trim() }));
    }
    if (data.brand && typeof data.brand === "string" && data.brand.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "brand", value: data.brand.trim() }));
    }
    if (data.unit && typeof data.unit === "string" && data.unit.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "unit", value: data.unit.trim() }));
    }
    if (data.gender && typeof data.gender === "string" && data.gender.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "gender", value: data.gender.trim() }));
    }
    if (data.referenceParty && typeof data.referenceParty === "string" && data.referenceParty.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "referenceParty", value: data.referenceParty.trim() }));
    }
    if (data.rackAddress && typeof data.rackAddress === "string" && data.rackAddress.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "rackAddress", value: data.rackAddress.trim() }));
    }
    if (data.availability && typeof data.availability === "string" && data.availability.trim()) {
      promises.push(upsertDropdownOption(userId, { field: "availability", value: data.availability.trim() }));
    }
    if (Array.isArray(data.colors)) {
      data.colors.forEach((col) => {
        if (col && typeof col === "string" && col.trim()) {
          promises.push(upsertDropdownOption(userId, { field: "color", value: col.trim() }));
        }
      });
    }
    await Promise.allSettled(promises);
  } catch (err) {
    console.error("Auto-persist dropdown options error:", err);
  }
};

// ======================================================
// Dropdown Options Services
// ======================================================

const DEFAULT_BUSINESS_TYPES = [
  "Individual / Proprietor",
  "Company",
  "Firm / Partnership",
  "Hindu Undivided Family (HUF)",
  "Association of Persons (AOP)",
  "Body of Individuals (BOI)",
  "Trust",
  "Local Authority",
  "Artificial Juridical Person",
  "Government",
  "Properiter",
  "Partnership",
  "Private Limited",
  "Public Limited",
  "LLP",
  "Individual",
  "HUF",
  "Society",
  "Joint Venture",
];

const DEFAULT_TRADE_CATEGORIES = [
  "Manufacturing",
  "Wholesale",
  "Retail",
  "Service",
  "E-Commerce",
  "Trader",
  "Distributor",
  "Job Worker",
];

const DEFAULT_ACCOUNT_HEADS = [
  "Sundry Debtors",
  "Sundry Creditors",
  "Employee",
  "Bank Accounts",
  "Cash-in-hand",
  "Direct Expenses",
  "Indirect Expenses",
  "Direct Incomes",
  "Indirect Incomes",
  "Capital Account",
  "Duties & Taxes",
  "Purchase Accounts",
  "Sales Accounts",
  "Loans & Advances",
  "Current Assets",
  "Current Liabilities",
  "Fixed Assets",
  "Investments",
];

const DEFAULT_DEPARTMENTS = [
  "Admin",
  "Cutting",
  "Stitching",
  "Finishing",
  "Store",
];

const DEFAULT_DESIGNATIONS = [
  "Admin",
  "Master",
  "Computer Operator",
  "Manager",
  "Supervisor",
];

const DEFAULT_SALARY_TYPES = [
  "Salaried",
  "Daily Wage",
  "Piece Rate",
  "Hourly",
];

const DEFAULT_WORKER_PROCESSES = [
  "Cutting",
  "Embroidery",
  "Stitching",
  "Ironing",
  "Packing",
  "Checking",
  "Sampling",
  "Printing",
  "Washing",
  "Finishing",
];

export const getDropdownOptionsService = async (userId) => {
  const [userSaved, deletedDefaultsMap, parties, existingProducts, variantColorAttrs] = await Promise.all([
    getAllMasterDropdownOptionsService(userId).catch((err) => {
      console.error("Error fetching master dropdown options:", err);
      return getDropdownOptionsByUserId(userId).catch(() => []);
    }),
    getDeletedDefaultsMap(userId).catch(() => new Map()),
    getPartiesByUserId(userId).catch((err) => {
      console.error("Error fetching parties:", err);
      return [];
    }),
    prisma.product
      .findMany({
        where: { userId },
        select: {
          category: true,
          subCategory: true,
          brand: true,
          unit: true,
          gender: true,
          referenceParty: true,
          rackAddress: true,
          availability: true,
          colors: true,
          gstRate: true,
        },
      })
      .catch((err) => {
        console.error("Error fetching existing products:", err);
        return [];
      }),
    prisma.productVariantAttribute
      .findMany({
        where: {
          productVariant: {
            product: { userId },
          },
          productAttribute: {
            attributeName: {
              in: ["Colour", "colour", "Color", "color"],
            },
          },
        },
        select: {
          attributeValue: true,
        },
      })
      .catch(() => []),
  ]);

  const variantColors = (variantColorAttrs || [])
    .flatMap((va) => (va.attributeValue ? va.attributeValue.split(",").map((s) => s.trim()) : []))
    .filter(Boolean);

  const productColors = (existingProducts || []).flatMap((p) => p.colors || []).filter(Boolean);

  // Build disabled + deleted lookup sets so deleted or deactivated options never leak through distinct lists
  const disabledMap = new Map();
  deletedDefaultsMap.forEach((delSet, nf) => {
    disabledMap.set(nf, new Set(delSet));
  });
  (userSaved || []).forEach((o) => {
    if (o.isActive === false || o.label === "__DELETED__") {
      const f = normalizeFieldKey(o.field);
      if (!disabledMap.has(f)) disabledMap.set(f, new Set());
      if (o.value) disabledMap.get(f).add(o.value.trim().toLowerCase());
      if (o.label && o.label !== "__DELETED__") disabledMap.get(f).add(o.label.trim().toLowerCase());
    }
  });

  const isNotDisabled = (field, val) => {
    if (val === null || val === undefined) return false;
    const disabledSet = disabledMap.get(normalizeFieldKey(field));
    return !disabledSet || !disabledSet.has(String(val).trim().toLowerCase());
  };

  return {
    savedOptions: userSaved,
    parties: parties.map((p) => p.partyName).filter((p) => Boolean(p) && isNotDisabled("referenceparty", p)),
    distinctFromProducts: {
      categories: [...new Set(existingProducts.map((p) => p.category).filter((c) => Boolean(c) && isNotDisabled("category", c)))],
      subCategories: [...new Set(existingProducts.map((p) => p.subCategory).filter((sc) => Boolean(sc) && isNotDisabled("subcategory", sc)))],
      brands: [...new Set(existingProducts.map((p) => p.brand).filter((b) => Boolean(b) && isNotDisabled("brand", b)))],
      units: [...new Set(existingProducts.map((p) => p.unit).filter((u) => Boolean(u) && isNotDisabled("unit", u)))],
      genders: [
        ...new Set(
          existingProducts
            .map((p) => p.gender)
            .filter((g) => Boolean(g) && isNotDisabled("gender", g))
        ),
      ],
      referenceParties: [...new Set(existingProducts.map((p) => p.referenceParty).filter((r) => Boolean(r) && isNotDisabled("referenceparty", r)))],
      rackAddresses: [...new Set(existingProducts.map((p) => p.rackAddress).filter((ra) => Boolean(ra) && isNotDisabled("rackaddress", ra)))],
      availabilities: [...new Set(existingProducts.map((p) => p.availability).filter((a) => Boolean(a) && isNotDisabled("availability", a)))],
      colors: [...new Set([...productColors, ...variantColors].filter((c) => Boolean(c) && isNotDisabled("color", c)))],
      gstRates: [...new Set(existingProducts.map((p) => p.gstRate).filter((g) => g !== null && g !== undefined && isNotDisabled("gstrate", g)))],
    },
  };
};

export const saveDropdownOptionService = async (userId, data) => {
  const rawField = data?.field ? String(data.field).trim().toLowerCase() : "";
  let targetField = rawField;
  if (rawField === "productcategory" || rawField === "category") {
    targetField = "category";
  } else if (rawField === "productsubcategory" || rawField === "subcategory") {
    targetField = "subcategory";
  } else if (rawField === "colour" || rawField === "colours") {
    targetField = "color";
  } else {
    targetField = normalizeFieldKey(rawField);
  }
  return await upsertDropdownOption(userId, {
    ...data,
    field: targetField,
    respectDeleted: false,
    emitSync: true,
  });
};


// ======================================================
// Save Product Image to NAS (Supports Multiple Angles)
// Path: /mnt/qnap-vms/product-image/<userName>/<masterSku>/<color>[_<angle>].<ext>
// ======================================================

export const saveProductImageService = async ({
  user,
  userName,
  masterSku,
  color,
  file,
  isAdditional = false,
  angle = null,
  replaceFileName = null,
}) => {
  const targetDir = await getProductImageDir(userName, masterSku);
  const ext = path.extname(file.originalname).toLowerCase() || ".png";
  const cleanColor = sanitizeFileName(color || "default");

  let fileName = "";
  if (replaceFileName) {
    // Replacing a specific angle file
    const safeReplace = path.basename(replaceFileName);
    try {
      await fs.promises.unlink(path.join(targetDir, safeReplace)).catch(() => {});
    } catch {}
    const baseReplace = path.parse(safeReplace).name;
    fileName = `${baseReplace}${ext}`;
  } else if (isAdditional || angle) {
    // Adding another angle for this color without removing existing ones
    let safeAngle = angle ? sanitizeFileName(angle) : null;
    if (!safeAngle) {
      const existing = await fs.promises.readdir(targetDir).catch(() => []);
      let maxIndex = 1;
      for (const f of existing) {
        const base = path.parse(f).name;
        if (base.toLowerCase() === cleanColor.toLowerCase()) {
          maxIndex = Math.max(maxIndex, 1);
        } else if (base.toLowerCase().startsWith(cleanColor.toLowerCase() + "_")) {
          const suffix = base.slice(cleanColor.length + 1);
          const num = parseInt(suffix, 10);
          if (!isNaN(num)) {
            maxIndex = Math.max(maxIndex, num);
          }
        }
      }
      safeAngle = String(maxIndex + 1);
    }
    fileName = `${cleanColor}_${safeAngle}${ext}`;
  } else {
    // Primary / cover image: replace base color file only, keeping additional angles
    try {
      const existing = await fs.promises.readdir(targetDir);
      for (const f of existing) {
        const base = path.parse(f).name.toLowerCase();
        if (base === cleanColor.toLowerCase()) {
          await fs.promises.unlink(path.join(targetDir, f)).catch(() => {});
        }
      }
    } catch (e) {}
    fileName = `${cleanColor}${ext}`;
  }

  const filePath = path.join(targetDir, fileName);
  await fs.promises.writeFile(filePath, file.buffer);

  const relativeImageUrl = `/api/v1/products/image?masterSku=${encodeURIComponent(masterSku)}&color=${encodeURIComponent(cleanColor)}&filename=${encodeURIComponent(fileName)}`;
  const primaryRelativeUrl = `/api/v1/products/image?masterSku=${encodeURIComponent(masterSku)}&color=${encodeURIComponent(cleanColor)}`;

  // Track primary image in database
  try {
    const product = await prisma.product.findFirst({
      where: { masterSku },
      include: {
        variants: {
          include: {
            attributes: {
              include: {
                productAttribute: true,
              },
            },
          },
        },
      },
    });

    if (product) {
      // Find all variants for this product matching the color
      const matchedVariantIds = (product.variants || [])
        .filter((v) => {
          const colAttr = v.attributes?.find((a) =>
            ["colour", "color"].includes((a.productAttribute?.attributeName || "").toLowerCase().trim())
          );
          if (colAttr) {
            return colAttr.attributeValue?.toLowerCase().trim() === cleanColor.toLowerCase().trim();
          }
          return false;
        })
        .map((v) => v.id);

      const updatePayload = {
        imageUrl: primaryRelativeUrl,
        imgfileurl: filePath,
      };

      if (matchedVariantIds.length > 0) {
        await prisma.productVariant.updateMany({
          where: { id: { in: matchedVariantIds } },
          data: updatePayload,
        });
      } else if (product.variants?.length === 1) {
        await prisma.productVariant.updateMany({
          where: { productId: product.id },
          data: updatePayload,
        });
      }

      await prisma.product.update({
        where: { id: product.id },
        data: updatePayload,
      });
    }
  } catch (dbErr) {
    console.warn("Failed to update imageUrl in database:", dbErr.message);
  }

  return {
    masterSku,
    color: cleanColor,
    fileName,
    imageUrl: `${relativeImageUrl}&t=${Date.now()}`,
    primaryImageUrl: `${primaryRelativeUrl}&t=${Date.now()}`,
  };
};

// ======================================================
// Delete Product Image / Angle
// ======================================================

export const deleteProductImageService = async ({ user, userName, masterSku, color, filename }) => {
  const targetDir = await getProductImageDir(userName, masterSku);
  const cleanColor = sanitizeFileName(color || "default");

  if (filename) {
    const safeFile = path.basename(filename);
    const filePath = path.join(targetDir, safeFile);
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  } else {
    const existing = await fs.promises.readdir(targetDir).catch(() => []);
    for (const f of existing) {
      const base = path.parse(f).name.toLowerCase();
      if (base === cleanColor.toLowerCase() || base.startsWith(cleanColor.toLowerCase() + "_")) {
        await fs.promises.unlink(path.join(targetDir, f)).catch(() => {});
      }
    }
  }

  return { success: true, masterSku, color, filename };
};

// ======================================================
// Reorder Product Images (Shuffle - First Image becomes Main)
// ======================================================

export const reorderProductImagesService = async ({ userName, masterSku, color, fileNames }) => {
  if (!masterSku || !color || !Array.isArray(fileNames) || fileNames.length === 0) {
    throw new Error("masterSku, color, and fileNames array are required.");
  }

  const cleanColor = sanitizeFileName(color || "default");
  let targetDir = await getProductImageDir(userName, masterSku);

  // If first file is not found in targetDir, search across storage roots to find the directory
  const firstSafe = path.basename(fileNames[0]);
  if (!fs.existsSync(path.join(targetDir, firstSafe))) {
    const foundPath = await findProductImageFile(masterSku, color, userName, firstSafe);
    if (foundPath) {
      targetDir = path.dirname(foundPath);
    }
  }

  // Two-step safe rename to prevent collisions
  // Step 1: Rename files in fileNames to unique temporary names
  const tempRenames = [];
  const timestamp = Date.now();
  for (let i = 0; i < fileNames.length; i++) {
    const originalName = path.basename(fileNames[i]);
    const originalPath = path.join(targetDir, originalName);
    if (fs.existsSync(originalPath)) {
      const ext = path.extname(originalName).toLowerCase() || ".png";
      const tempName = `__tmp_reorder_${timestamp}_${i}_${Math.random().toString(36).substring(2, 6)}${ext}`;
      const tempPath = path.join(targetDir, tempName);
      await fs.promises.rename(originalPath, tempPath);
      tempRenames.push({ originalPath, tempPath, ext, newIndex: i });
    }
  }

  // Step 2: Rename from temp names to their final positional names
  // Index 0 is the MAIN image: cleanColor.ext
  // Index i (i >= 1): cleanColor_${i + 1}.ext
  let newMainFilePath = null;
  const completedRenames = [];
  for (const item of tempRenames) {
    const { originalPath, tempPath, ext, newIndex } = item;
    const finalName = newIndex === 0 ? `${cleanColor}${ext}` : `${cleanColor}_${newIndex + 1}${ext}`;
    const finalPath = path.join(targetDir, finalName);
    await fs.promises.rename(tempPath, finalPath);
    completedRenames.push({ originalPath, tempPath, finalPath });
    if (newIndex === 0) {
      newMainFilePath = finalPath;
    }
  }

  // Update Database: primary imageUrl & imgfileurl
  const primaryRelativeUrl = `/api/v1/products/image?masterSku=${encodeURIComponent(masterSku)}&color=${encodeURIComponent(cleanColor)}`;

  try {
    const product = await prisma.product.findFirst({
      where: { masterSku },
      include: {
        variants: {
          include: {
            attributes: {
              include: { productAttribute: true },
            },
          },
        },
      },
    });

    if (product) {
      const matchedVariantIds = (product.variants || [])
        .filter((v) => {
          const colAttr = v.attributes?.find((a) =>
            ["colour", "color"].includes((a.productAttribute?.attributeName || "").toLowerCase().trim())
          );
          if (colAttr) {
            return colAttr.attributeValue?.toLowerCase().trim() === cleanColor.toLowerCase().trim();
          }
          return false;
        })
        .map((v) => v.id);

      const updatePayload = {
        imageUrl: primaryRelativeUrl,
        ...(newMainFilePath ? { imgfileurl: newMainFilePath } : {}),
      };

      if (matchedVariantIds.length > 0) {
        await prisma.productVariant.updateMany({
          where: { id: { in: matchedVariantIds } },
          data: updatePayload,
        });
      } else if (product.variants?.length === 1) {
        await prisma.productVariant.updateMany({
          where: { productId: product.id },
          data: updatePayload,
        });
      }

      await prisma.product.update({
        where: { id: product.id },
        data: updatePayload,
      });
    }
  } catch (dbErr) {
    // Roll back disk renames so disk and DB never go out of sync
    try {
      for (const r of completedRenames) {
        if (fs.existsSync(r.finalPath)) {
          await fs.promises.rename(r.finalPath, r.tempPath);
        }
      }
      for (const r of completedRenames) {
        if (fs.existsSync(r.tempPath)) {
          await fs.promises.rename(r.tempPath, r.originalPath);
        }
      }
    } catch (rollbackErr) {
      console.error("Failed to rollback reordered images after DB error:", rollbackErr);
    }
    throw dbErr;
  }

  // Return the updated gallery for this SKU
  const { galleryByColor } = await findAllProductImagesForSku(masterSku);
  const updatedGallery =
    galleryByColor[cleanColor] ||
    Object.entries(galleryByColor).find(([k]) => k.toLowerCase() === cleanColor.toLowerCase())?.[1] ||
    Object.values(galleryByColor)[0] ||
    [];

  return {
    success: true,
    masterSku,
    color: cleanColor,
    primaryImageUrl: `${primaryRelativeUrl}&t=${Date.now()}`,
    gallery: updatedGallery,
  };
};
