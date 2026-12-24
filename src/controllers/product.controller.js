import prisma from '../config/prisma.js';
import fs from 'fs';
import path from 'path';
import { findProductImageFile, findAllProductImagesForSku } from '../utils/productImagePath.js';
import {
  createProductSchema,
  updateProductSchema,
  updateProductStatusSchema,
  createDropdownOptionSchema,
} from "../validations/product.validation.js";

import {
  createProductService,
  getAllProductsService,
  getProductByIdService,
  updateProductService,
  deleteProductService,
  bulkDeleteProductsService,
  updateProductStatusService,
  getProductStatsService,
  importProductsFromExcelService,
  getDropdownOptionsService,
  saveDropdownOptionService,
  saveProductImageService,
  deleteProductImageService,
  reorderProductImagesService,
} from "../services/product.service.js";
import { validateProductBlankTemplateExcel } from "../utils/profileExcelImports.js";

// ======================================================
// Create Product
// ======================================================

export const createProduct = async (req, res, next) => {
  try {
    const data = createProductSchema.parse(req.body);

    const product = await createProductService(req.user.id, data);

    return res.status(201).json({
      success: true,
      message: "Product created successfully.",
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Get All Products
// ======================================================

export const getAllProducts = async (req, res, next) => {
  try {
    const products = await getAllProductsService(req.user.id);

    return res.status(200).json({
      success: true,
      data: products,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Get Product By Id
// ======================================================

export const getProductById = async (req, res, next) => {
  try {
    const product = await getProductByIdService(
      req.params.id,
      req.user.id,
    );

    return res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Update Product
// ======================================================

export const updateProduct = async (req, res, next) => {
  try {
    const data = updateProductSchema.parse(req.body);

    const product = await updateProductService(
      req.params.id,
      req.user.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Product updated successfully.",
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Delete Product
// ======================================================

export const deleteProduct = async (req, res, next) => {
  try {
    await deleteProductService(req.params.id, req.user.id);

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Bulk Delete Products
// ======================================================

export const bulkDeleteProducts = async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one product to delete.",
      });
    }

    const result = await bulkDeleteProductsService(ids, req.user.id);

    const message =
      result.skippedCount > 0
        ? `Deleted ${result.deletedCount} product(s). Skipped ${result.skippedCount} product(s) used in Stock Transfers.`
        : `Successfully deleted ${result.deletedCount} product(s).`;

    return res.status(200).json({
      success: true,
      message,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Update Product Status
// ======================================================

export const updateProductStatus = async (req, res, next) => {
  try {
    const { isActive } = updateProductStatusSchema.parse(req.body);

    const product = await updateProductStatusService(
      req.params.id,
      req.user.id,
      isActive,
    );

    return res.status(200).json({
      success: true,
      message: `Product ${
        isActive ? "activated" : "deactivated"
      } successfully.`,
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Get Product Stats
// ======================================================

// ======================================================
// Revise Product Prices (RR & DR batch update)
// ======================================================

export const reviseProductPrices = async (req, res, next) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one product item is required.",
      });
    }

    const validUpdates = items
      .filter((item) => item && typeof item.productId === "string" && item.productId.trim())
      .map((item) => {
        const data = {};
        if (
          item.retailRate !== undefined &&
          item.retailRate !== null &&
          !Number.isNaN(Number(item.retailRate))
        ) {
          data.retailRate = Math.max(0, Number(item.retailRate));
        }
        if (
          item.dealerRate !== undefined &&
          item.dealerRate !== null &&
          !Number.isNaN(Number(item.dealerRate))
        ) {
          data.dealerRate = Math.max(0, Number(item.dealerRate));
        }
        return prisma.product.updateMany({
          where: {
            id: item.productId,
            userId: req.user.id,
          },
          data,
        });
      });

    const updated = await prisma.$transaction(validUpdates);
    const totalUpdated = updated.reduce((sum, r) => sum + (r.count || 0), 0);

    return res.status(200).json({
      success: true,
      message: `Revised prices for ${totalUpdated} product(s).`,
      data: { updatedCount: totalUpdated },
    });
  } catch (error) {
    next(error);
  }
};

export const getProductStats = async (req, res, next) => {
  try {
    const stats = await getProductStatsService(req.user.id);

    return res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Import Products From Excel
// ======================================================

export const importProductsFromExcel = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file (.xlsx or .xls).",
      });
    }

    if (req.body?.strictTemplate === "true" || req.query?.strictTemplate === "true") {
      validateProductBlankTemplateExcel(req.file.buffer);
    }

    const result = await importProductsFromExcelService(
      req.user.id,
      req.file.buffer,
      req.body?.mode === "create",
      { updateOnly: req.body?.mode === "update" },
    );

    if (result.errors && result.errors.length > 0) {
      const preview = result.errors
        .slice(0, 5)
        .map((e) => (e?.row ? `Row ${e.row}: ${e.error || e.message}` : e?.error || String(e)))
        .join(" | ");
      const suffix =
        result.errors.length > 5
          ? ` (and ${result.errors.length - 5} more error(s))`
          : "";
      return res.status(400).json({
        success: false,
        message: `${preview}${suffix}`,
        data: result,
      });
    }

    if (result.importedCount === 0 && result.updatedCount === 0) {
      return res.status(400).json({
        success: false,
        message: result.message || "No valid product records were processed.",
        data: result,
      });
    }

    return res.status(200).json({
      success: true,
      message: result.message || `Successfully updated ${result.importedCount} record(s).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};


// ======================================================
// Get Dropdown Options
// ======================================================

export const getDropdownOptions = async (req, res, next) => {
  try {
    const options = await getDropdownOptionsService(req.user.id);
    return res.status(200).json({
      success: true,
      data: options,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Save Dropdown Option
// ======================================================

export const saveDropdownOption = async (req, res, next) => {
  try {
    const data = createDropdownOptionSchema.parse(req.body);
    const option = await saveDropdownOptionService(req.user.id, data);
    return res.status(201).json({
      success: true,
      message: "Option saved successfully.",
      data: option,
    });
  } catch (error) {
    next(error);
  }
};


// ======================================================
// Upload Product Image to NAS (Supports Single or Multiple Angles)
// ======================================================

export const uploadProductImage = async (req, res, next) => {
  try {
    const rawFiles = [];
    if (req.file) rawFiles.push(req.file);
    if (Array.isArray(req.files?.image)) rawFiles.push(...req.files.image);
    if (Array.isArray(req.files?.file)) rawFiles.push(...req.files.file);
    if (Array.isArray(req.files?.images)) rawFiles.push(...req.files.images);

    if (rawFiles.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No image file provided. Please upload an image.",
      });
    }

    const { masterSku, color, angle, isAdditional, replaceFileName } = req.body;
    if (!masterSku) {
      return res.status(400).json({
        success: false,
        message: "masterSku is required for uploading product image.",
      });
    }

    const userName = req.user?.username || req.user?.fullName || "default";
    const savedResults = [];

    for (let i = 0; i < rawFiles.length; i++) {
      const currentFile = rawFiles[i];
      // If multiple files uploaded, the subsequent files are marked as additional angles
      const shouldBeAdditional =
        rawFiles.length > 1 ? i > 0 || String(isAdditional) === "true" : String(isAdditional) === "true";

      const resItem = await saveProductImageService({
        user: req.user,
        userName,
        masterSku,
        color: color || "default",
        file: currentFile,
        isAdditional: shouldBeAdditional,
        angle: rawFiles.length === 1 ? angle : null,
        replaceFileName: rawFiles.length === 1 ? replaceFileName : null,
      });
      savedResults.push(resItem);
    }

    return res.status(200).json({
      success: true,
      message:
        rawFiles.length > 1
          ? `Uploaded ${rawFiles.length} image angles successfully.`
          : "Product image uploaded successfully.",
      data: savedResults.length === 1 ? savedResults[0] : savedResults,
      items: savedResults,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Stream Product Image from NAS
// ======================================================

export const streamProductImage = async (req, res, next) => {
  try {
    const { masterSku, color, userName, id, filename } = req.query;
    let filePath = null;

    // 1. Direct filename lookup if provided
    if (masterSku && filename) {
      filePath = await findProductImageFile(masterSku, color || "default", userName, filename);
    }

    // 2. Direct ID lookup in database if provided
    if (!filePath && id) {
      const variant = await prisma.productVariant.findUnique({
        where: { id },
        select: { imgfileurl: true },
      });
      if (variant?.imgfileurl && fs.existsSync(variant.imgfileurl)) {
        filePath = variant.imgfileurl;
      }
    }

    // 3. Database lookup by masterSku and color
    if (!filePath && masterSku && color) {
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
        const cleanColor = String(color).trim().toLowerCase();
        const matchedVariant = (product.variants || []).find((v) => {
          const colAttr = v.attributes?.find((a) =>
            ["colour", "color"].includes((a.productAttribute?.attributeName || "").toLowerCase().trim())
          );
          return colAttr && colAttr.attributeValue?.toLowerCase().trim() === cleanColor;
        });

        if (matchedVariant?.imgfileurl && fs.existsSync(matchedVariant.imgfileurl)) {
          filePath = matchedVariant.imgfileurl;
        } else if (
          (!cleanColor || cleanColor === "default" || cleanColor === "standard") &&
          product.imgfileurl &&
          fs.existsSync(product.imgfileurl)
        ) {
          filePath = product.imgfileurl;
        }
      }
    }

    // 4. Fallback to scanning disk via findProductImageFile
    if (!filePath && masterSku && color) {
      filePath = await findProductImageFile(masterSku, color, userName);
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).send("Image not found");
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".svg": "image/svg+xml",
      ".avif": "image/avif",
    };
    const contentType = mimeTypes[ext] || "application/octet-stream";
    const stat = fs.statSync(filePath);

    res.writeHead(200, {
      "Content-Length": stat.size,
      "Content-Type": contentType,
      "Cache-Control": req.query.t ? "public, max-age=31536000, immutable" : "no-cache, must-revalidate",
      "Access-Control-Allow-Origin": "*",
    });

    return fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Get All Product Images & Angles for SKU
// ======================================================

export const getProductImages = async (req, res, next) => {
  try {
    const { masterSku } = req.query;
    if (!masterSku) {
      return res.status(400).json({
        success: false,
        message: "masterSku is required",
      });
    }

    const { primaryByColor = {}, galleryByColor = {} } = await findAllProductImagesForSku(masterSku);
    const data = {};
    for (const [colorName, item] of Object.entries(primaryByColor)) {
      data[colorName] =
        item.url ||
        `/api/v1/products/image?masterSku=${encodeURIComponent(masterSku)}&color=${encodeURIComponent(colorName)}`;
    }

    return res.status(200).json({
      success: true,
      data, // Primary image url map (100% backward compatible)
      gallery: galleryByColor, // Full array of angle images per color
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Delete Product Image Angle
// ======================================================

export const deleteProductImage = async (req, res, next) => {
  try {
    const { masterSku, color, filename } = req.query;
    if (!masterSku || !color) {
      return res.status(400).json({
        success: false,
        message: "masterSku and color are required to delete an image.",
      });
    }

    const userName = req.user?.username || req.user?.fullName || "default";
    const result = await deleteProductImageService({
      user: req.user,
      userName,
      masterSku,
      color,
      filename,
    });

    return res.status(200).json({
      success: true,
      message: "Product image deleted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// Reorder Product Images (Shuffle - First Image becomes Main)
// ======================================================

export const reorderProductImages = async (req, res, next) => {
  try {
    const { masterSku, color, fileNames } = req.body;
    if (!masterSku || !color || !Array.isArray(fileNames) || fileNames.length === 0) {
      return res.status(400).json({
        success: false,
        message: "masterSku, color, and fileNames array are required for reordering.",
      });
    }

    const userName = req.user?.username || req.user?.fullName || "default";
    const result = await reorderProductImagesService({
      userName,
      masterSku,
      color,
      fileNames,
    });

    return res.status(200).json({
      success: true,
      message: "Product images reordered successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
