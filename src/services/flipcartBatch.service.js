import path from "path";
import fs from "fs";
import {
  createFlipcartProcessBatch,
  getFlipcartProcessBatchesHistory,
  getFlipcartProcessBatchById,
  getFlipcartBatchFilePathsById,
  deleteExpiredFlipcartProcessBatches,
  deleteFlipcartBatch,
  updateFlipcartBatchFiles,
  deleteOrphanedFlipcartBatchFolders,
} from "../repositories/flipcartBatch.repository.js";
import {
  getFlipcartBatchDir,
  resolveBatchFilePath,
} from "../utils/flipcartBatchNasPath.js";
import { getIO } from "../socket/socket.js";

/**
 * Helper to construct public URL for a batch file
 */
const buildFileUrl = (baseUrl, relativePath) => {
  if (!relativePath) return null;
  const cleanBase = baseUrl ? baseUrl.replace(/\/+$/, "") : "";
  const cleanRel = relativePath.startsWith("/") ? relativePath : `/${relativePath}`;
  return `${cleanBase}${cleanRel}`;
};

/**
 * Save newly processed Flipkart batch
 */
export const saveBatchService = async ({
  userId,
  summary,
  results,
  uploadedFiles,
  base64Files,
  batchNumber,
  batchDate,
  baseUrl = process.env.BACKEND_URL || "http://localhost:5000",
  batchId,
}) => {
  const currentBatchId =
    batchId || `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uploadDir = getFlipcartBatchDir(currentBatchId);

  const filePaths = {};
  const fileUrls = {};

  // 1. Process files from multer disk storage if present
  if (uploadedFiles) {
    const fileList = Array.isArray(uploadedFiles)
      ? uploadedFiles
      : Object.values(uploadedFiles).flat().filter(Boolean);

    const findFile = (target) =>
      fileList.find(
        (f) =>
          f.fieldname === target ||
          f.filename?.toLowerCase().includes(target.toLowerCase())
      );

    const shipping =
      findFile("shippingLabelsPdf") ||
      findFile("shipping_labels") ||
      findFile("shippingLabels");
    if (shipping) {
      const relPath = `/uploads/flipcart-batches/${currentBatchId}/${shipping.filename}`;
      filePaths.shippingLabelsPdfPath = shipping.path;
      fileUrls.shippingLabelsPdfUrl = buildFileUrl(baseUrl, relPath);
    }

    const tax =
      findFile("taxInvoicesPdf") ||
      findFile("tax_invoices") ||
      findFile("taxInvoices");
    if (tax) {
      const relPath = `/uploads/flipcart-batches/${currentBatchId}/${tax.filename}`;
      filePaths.taxInvoicesPdfPath = tax.path;
      fileUrls.taxInvoicesPdfUrl = buildFileUrl(baseUrl, relPath);
    }

    const original =
      findFile("originalPdf") ||
      findFile("original_pdf") ||
      findFile("originalPdfFile");
    if (original) {
      const relPath = `/uploads/flipcart-batches/${currentBatchId}/${original.filename}`;
      filePaths.originalPdfPath = original.path;
      fileUrls.originalPdfUrl = buildFileUrl(baseUrl, relPath);
    }
  }

  // 2. Fallback: If sent as base64 in body, write to disk
  if (base64Files) {
    if (
      !filePaths.shippingLabelsPdfPath &&
      (base64Files.shippingLabelsPdfBase64 || base64Files.shippingLabelsBase64)
    ) {
      const raw =
        base64Files.shippingLabelsPdfBase64 || base64Files.shippingLabelsBase64;
      const filePath = path.join(uploadDir, "shipping_labels.pdf");
      const cleanB64 = raw.includes(",") ? raw.split(",")[1] : raw;
      await fs.promises.writeFile(filePath, Buffer.from(cleanB64, "base64"));
      filePaths.shippingLabelsPdfPath = filePath;
      fileUrls.shippingLabelsPdfUrl = buildFileUrl(
        baseUrl,
        `/uploads/flipcart-batches/${currentBatchId}/shipping_labels.pdf`
      );
    }

    if (
      !filePaths.taxInvoicesPdfPath &&
      (base64Files.taxInvoicesPdfBase64 || base64Files.taxInvoicesBase64)
    ) {
      const raw =
        base64Files.taxInvoicesPdfBase64 || base64Files.taxInvoicesBase64;
      const filePath = path.join(uploadDir, "tax_invoices.pdf");
      const cleanB64 = raw.includes(",") ? raw.split(",")[1] : raw;
      await fs.promises.writeFile(filePath, Buffer.from(cleanB64, "base64"));
      filePaths.taxInvoicesPdfPath = filePath;
      fileUrls.taxInvoicesPdfUrl = buildFileUrl(
        baseUrl,
        `/uploads/flipcart-batches/${currentBatchId}/tax_invoices.pdf`
      );
    }

    if (
      !filePaths.originalPdfPath &&
      (base64Files.originalPdfBase64 || base64Files.originalBase64)
    ) {
      const raw =
        base64Files.originalPdfBase64 || base64Files.originalBase64;
      const filePath = path.join(uploadDir, "original_pdf.pdf");
      const cleanB64 = raw.includes(",") ? raw.split(",")[1] : raw;
      await fs.promises.writeFile(filePath, Buffer.from(cleanB64, "base64"));
      filePaths.originalPdfPath = filePath;
      fileUrls.originalPdfUrl = buildFileUrl(
        baseUrl,
        `/uploads/flipcart-batches/${currentBatchId}/original_pdf.pdf`
      );
    }
  }

  // Save to database
  const batch = await createFlipcartProcessBatch({
    userId,
    batchNumber,
    batchDate,
    summary,
    results,
    fileUrls,
    filePaths,
  });

  return batch;
};

/**
 * Get 7-day history list of active batches
 */
export const getBatchHistoryService = async (userId, days = 7) => {
  return await getFlipcartProcessBatchesHistory(userId, days);
};

/**
 * Get full batch details by ID
 */
export const getBatchByIdService = async (userId, batchId) => {
  const batch = await getFlipcartProcessBatchById(userId, batchId);
  if (!batch) {
    throw new Error("Flipkart Batch not found or has already expired.");
  }
  return batch;
};

/**
 * Get file path for streaming a specific batch file
 */
export const getBatchFilePathService = async (userId, batchId, fileType) => {
  const batch = await getFlipcartBatchFilePathsById(userId, batchId);
  if (!batch) {
    throw new Error("Flipkart Batch not found or has already expired.");
  }

  let filePath = null;
  let fileName = `${fileType}.pdf`;

  if (fileType === "shipping-labels" || fileType === "shippingLabels") {
    filePath = batch.shippingLabelsPdfPath;
    fileName = `Flipcart_Shipping_Labels_${batch.id}.pdf`;
  } else if (fileType === "tax-invoices" || fileType === "taxInvoices") {
    filePath = batch.taxInvoicesPdfPath;
    fileName = `Flipcart_Tax_Invoices_${batch.id}.pdf`;
  } else if (fileType === "original") {
    filePath = batch.originalPdfPath;
    fileName = batch.pdfFileName || `Flipcart_Original_${batch.id}.pdf`;
  }

  if (!filePath || !fs.existsSync(filePath)) {
    filePath = resolveBatchFilePath(filePath, batch.id, fileName);
  }

  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Requested file "${fileType}" not found on server.`);
  }

  return { filePath, fileName };
};

/**
 * Delete expired batches (hourly cleanup)
 */
export const deleteExpiredBatchesService = async () => {
  const result = await deleteExpiredFlipcartProcessBatches();
  const orphanedResult = await deleteOrphanedFlipcartBatchFolders();
  return { ...result, orphanedDeleted: orphanedResult?.count || 0 };
};

/**
 * Delete a batch and its printed orders
 */
export const deleteFlipcartBatchService = async (userId, batchId) => {
  const result = await deleteFlipcartBatch(userId, batchId);
  try {
    getIO().to(`user:${userId}`).emit("flipcartBatchDeleted", { userId, batchId });
    console.log(`📡 [Socket] Emitted flipcartBatchDeleted to user:${userId} (Batch: ${batchId})`);
  } catch (e) {
    // Socket emit is non-critical
  }
  return result;
};

/**
 * Attach or update files for an existing Flipkart batch
 */
export const attachBatchFilesService = async ({
  userId,
  batchId,
  uploadedFiles,
  baseUrl = process.env.BACKEND_URL || "http://localhost:5000",
}) => {
  if (!batchId) {
    throw new Error("batchId is required to attach files");
  }

  const batch = await getFlipcartProcessBatchById(userId, batchId);
  if (!batch) {
    throw new Error("Batch not found or unauthorized");
  }

  const filePaths = {};
  const fileUrls = {};

  if (uploadedFiles) {
    const fileList = Array.isArray(uploadedFiles)
      ? uploadedFiles
      : Object.values(uploadedFiles).flat().filter(Boolean);

    const findFile = (target) =>
      fileList.find(
        (f) =>
          f.fieldname === target ||
          f.filename?.toLowerCase().includes(target.toLowerCase())
      );

    const shipping =
      findFile("shippingLabelsPdf") ||
      findFile("shipping_labels") ||
      findFile("shippingLabels");
    if (shipping) {
      const relPath = `/uploads/flipcart-batches/${batchId}/${shipping.filename}`;
      filePaths.shippingLabelsPdfPath = shipping.path;
      fileUrls.shippingLabelsPdfUrl = buildFileUrl(baseUrl, relPath);
    }

    const tax =
      findFile("taxInvoicesPdf") ||
      findFile("tax_invoices") ||
      findFile("taxInvoices");
    if (tax) {
      const relPath = `/uploads/flipcart-batches/${batchId}/${tax.filename}`;
      filePaths.taxInvoicesPdfPath = tax.path;
      fileUrls.taxInvoicesPdfUrl = buildFileUrl(baseUrl, relPath);
    }

    const original =
      findFile("originalPdf") ||
      findFile("original_pdf") ||
      findFile("originalPdfFile");
    if (original) {
      const relPath = `/uploads/flipcart-batches/${batchId}/${original.filename}`;
      filePaths.originalPdfPath = original.path;
      fileUrls.originalPdfUrl = buildFileUrl(baseUrl, relPath);
    }
  }

  const updated = await updateFlipcartBatchFiles(
    userId,
    batchId,
    fileUrls,
    filePaths
  );
  return updated;
};
