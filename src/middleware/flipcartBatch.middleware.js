import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getFlipcartBatchDir } from "../utils/flipcartBatchNasPath.js";

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      if (!req.batchId) {
        req.batchId = `batch_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      }
      const uploadDir = getFlipcartBatchDir(req.batchId);
      cb(null, uploadDir);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    let baseName = file.originalname
      ? path.parse(file.originalname).name.replace(/[^a-zA-Z0-9_-]/g, "_")
      : "file";

    if (
      file.fieldname === "shippingLabelsPdf" ||
      file.fieldname === "shipping_labels" ||
      file.fieldname === "shippingLabels"
    ) {
      baseName = "shipping_labels";
    } else if (
      file.fieldname === "taxInvoicesPdf" ||
      file.fieldname === "tax_invoices" ||
      file.fieldname === "taxInvoices"
    ) {
      baseName = "tax_invoices";
    } else if (
      file.fieldname === "originalPdf" ||
      file.fieldname === "original_pdf"
    ) {
      baseName = "original_pdf";
    }

    cb(null, `${baseName}_${Date.now()}_${Math.floor(Math.random() * 1000)}.pdf`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: 2 * 1024 * 1024 * 1024, // 2GB per file
    fieldSize: 200 * 1024 * 1024,      // 200MB for results and summary JSON
    fields: 100,
    files: 100,
    parts: 200,
  },
  fileFilter(req, file, cb) {
    const isAllowed =
      !file.mimetype ||
      file.mimetype === "application/pdf" ||
      file.mimetype === "application/octet-stream" ||
      file.originalname.toLowerCase().endsWith(".pdf");

    if (isAllowed) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files (.pdf) are allowed."), false);
    }
  },
}).any();

export const uploadFlipcartBatchFiles = (req, res, next) => {
  uploadMiddleware(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      console.error("[Multer Error in Flipcart Batch Upload]:", err);
      return res.status(400).json({
        success: false,
        message: `Upload error: ${err.message} (${err.code} on field ${err.field || "unknown"})`,
      });
    } else if (err) {
      console.error("[General Upload Error in Flipcart Batch]:", err);
      return res.status(400).json({
        success: false,
        message: err.message || "Failed to process batch files",
      });
    }
    next();
  });
};
