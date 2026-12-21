import uploadImage, { validateImageMagicBytes } from '../middleware/uploadImage.middleware.js';
import express from "express";
import { requirePermission, requireAnyPermission } from "../middleware/permission.middleware.js";

import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import { vendorSources, importVendorProducts } from "../controllers/vendorProduct.controller.js";

import {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  bulkDeleteProducts,
  updateProductStatus,
  getProductStats,
  importProductsFromExcel,
  getDropdownOptions,
  saveDropdownOption,
  uploadProductImage,
  getProductImages,
  streamProductImage,
  deleteProductImage,
  reorderProductImages,
  reviseProductPrices,
} from "../controllers/product.controller.js";

const router = express.Router();

// ======================================================
// Product Routes
// ======================================================

router.get("/dropdown-options", verifyJWT, getDropdownOptions);
router.post("/dropdown-options", verifyJWT, saveDropdownOption);

router.route("/import-amazon")
  .all(verifyJWT, requirePermission("settings/manage-product", "create"))
  .get(vendorSources)
  .post(importVendorProducts);

router.post("/import-amazon/masters", verifyJWT, requirePermission("settings/manage-product", "create"),
  (req, res, next) => {
    if (!req.body?.selection) return res.status(400).json({ message: "Enter at least one Master SKU." });
    return importVendorProducts(req, res, next);
  });

router.post("/import-excel", verifyJWT, requirePermission("settings/manage-product", "create"), excelUpload.single("file"), importProductsFromExcel);

router.post("/bulk-delete", verifyJWT, requirePermission("settings/manage-product", "delete"), bulkDeleteProducts);

router.post("/", verifyJWT, requirePermission("settings/manage-product", "create"), createProduct);

router.get("/stats", verifyJWT, requirePermission("settings/manage-product", "read"), getProductStats);

router.get(
  "/gallery",
  verifyJWT,
  requireAnyPermission([
    ["sales/product-gallery", "read"],
    ["sales/sales-challan", "read"],
    ["settings/manage-product", "read"],
  ]),
  getAllProducts
);

router.patch(
  "/revise-prices",
  verifyJWT,
  requireAnyPermission([
    ["sales/product-gallery", "update"],
    ["sales/sales-challan", "update"],
    ["settings/manage-product", "update"],
  ]),
  reviseProductPrices
);

router.get("/", verifyJWT, requirePermission("settings/manage-product", "read"), getAllProducts);


// Product Image endpoints (NAS VMS storage, supports multiple angle images)
router.post(
  "/upload-image",
  verifyJWT,
  requireAnyPermission([
    ["settings/manage-product", "update"],
    ["settings/manage-product", "create"],
    ["sales/product-gallery", "update"],
  ]),
  uploadImage.fields([
    { name: "image", maxCount: 10 },
    { name: "file", maxCount: 10 },
    { name: "images", maxCount: 10 },
  ]),
  validateImageMagicBytes,
  uploadProductImage
);
router.get("/images", verifyJWT, getProductImages);
router.get("/image", streamProductImage);
router.post(
  "/reorder-images",
  verifyJWT,
  requireAnyPermission([
    ["settings/manage-product", "update"],
    ["sales/product-gallery", "update"],
  ]),
  reorderProductImages
);
router.delete(
  "/image",
  verifyJWT,
  requireAnyPermission([
    ["settings/manage-product", "delete"],
    ["settings/manage-product", "update"],
    ["sales/product-gallery", "update"],
  ]),
  deleteProductImage
);

router.get("/:id", verifyJWT, requirePermission("settings/manage-product", "read"), getProductById);

router.patch("/:id/status", verifyJWT, requirePermission("settings/manage-product", "update"), updateProductStatus);

router.put("/:id", verifyJWT, requirePermission("settings/manage-product", "update"), updateProduct);

router.delete("/:id", verifyJWT, requirePermission("settings/manage-product", "delete"), deleteProduct);

export default router;
