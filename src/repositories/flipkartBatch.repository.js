import prisma from "../config/prisma.js";
import fs from "fs";
import path from "path";
import { getFlipkartBatchDir, getFlipkartBatchRootDir } from "../utils/flipkartBatchNasPath.js";

/**
 * Convert any date to India Standard Time (IST, UTC+05:30) representation
 * so PostgreSQL timestamp without time zone stores the actual local Indian time.
 */
export const getIstDate = (date = new Date()) => {
  const istOffsetMs = (5 * 60 + 30) * 60 * 1000;
  return new Date(date.getTime() + istOffsetMs);
};

/**
 * Calculate expiration timestamp: 6:00 PM (18:00:00.000) on the 7th day in IST.
 * Stored into PostgreSQL as literal 18:00:00 on the 7th day.
 */
export const calculateSeventhDay6Pm = (createdAt = new Date()) => {
  const year = createdAt.getUTCFullYear();
  const month = createdAt.getUTCMonth();
  const day = createdAt.getUTCDate() + 7;
  return new Date(Date.UTC(year, month, day, 18, 0, 0, 0));
};

/**
 * Save a newly processed Flipkart batch
 */
export const createFlipkartProcessBatch = async ({
  userId,
  batchNumber,
  batchDate,
  summary,
  results,
  fileUrls = {},
  filePaths = {},
}) => {
  const now = new Date();
  const istNow = getIstDate(now);
  const expiresAt = calculateSeventhDay6Pm(now);

  const totalOrders = Number(
    summary?.totalOrders || (Array.isArray(results) ? results.length : 0)
  );

  const created = await prisma.flipkartProcessBatch.create({
    data: {
      userId,
      batchNumber:
        batchNumber ||
        `FC-BATCH-${istNow.toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(
          1000 + Math.random() * 9000
        )}`,
      batchDate: batchDate ? getIstDate(new Date(batchDate)) : istNow,
      totalOrders,
      pdfFileName: summary?.pdfFileName || null,
      summary: summary || {},
      results: Array.isArray(results) ? results : [],
      shippingLabelsPdfPath: filePaths.shippingLabelsPdfPath || null,
      shippingLabelsPdfUrl: fileUrls.shippingLabelsPdfUrl || null,
      taxInvoicesPdfPath: filePaths.taxInvoicesPdfPath || null,
      taxInvoicesPdfUrl: fileUrls.taxInvoicesPdfUrl || null,
      originalPdfPath: filePaths.originalPdfPath || null,
      originalPdfUrl: fileUrls.originalPdfUrl || null,
      createdAt: istNow,
      updatedAt: istNow,
      expiresAt,
    },
  });

  return created;
};

/**
 * Get Flipkart batches history for the last 7 days (active until 6:00 PM on 7th day)
 */
export const getFlipkartProcessBatchesHistory = async (userId, days = 7) => {
  const istNow = getIstDate(new Date());

  const batches = await prisma.flipkartProcessBatch.findMany({
    where: {
      userId,
      expiresAt: { gt: istNow },
    },
    select: {
      id: true,
      batchNumber: true,
      batchDate: true,
      totalOrders: true,
      pdfFileName: true,
      summary: true,
      shippingLabelsPdfUrl: true,
      taxInvoicesPdfUrl: true,
      originalPdfUrl: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  // Dynamically correct summary printed data using FlipkartOrder table truth
  const batchIds = batches.map((b) => b.id);
  const printedOrders = await prisma.flipkartOrder.findMany({
    where: { userId, batchId: { in: batchIds } },
    select: { batchId: true, orderId: true, awb: true },
  });

  const printsByBatch = {};
  printedOrders.forEach((o) => {
    if (o.batchId) {
      if (!printsByBatch[o.batchId]) printsByBatch[o.batchId] = [];
      printsByBatch[o.batchId].push(o);
    }
  });

  batches.forEach((b) => {
    // Auto-heal legacy records corrupted by old Date.UTC bug (expiresAt stored in 2028)
    if (b.expiresAt && b.expiresAt.getUTCFullYear() > 2026) {
      const c = b.createdAt || new Date();
      b.expiresAt = calculateSeventhDay6Pm(c);
      prisma.flipkartProcessBatch
        .update({
          where: { id: b.id },
          data: { expiresAt: b.expiresAt },
        })
        .catch(() => { });
    }

    const actualPrints = printsByBatch[b.id] || [];
    if (b.summary && typeof b.summary === "object") {
      b.summary.printedCount = actualPrints.length;
      // Preserve accurately stored printedIndices rather than generating dummy sequential [0, 1... N]
      const existingIndices = Array.isArray(b.summary.printedIndices)
        ? b.summary.printedIndices
        : [];
      if (actualPrints.length === 0 && existingIndices.length === 0) {
        b.summary.printedIndices = [];
        b.summary.printedOrderIds = [];
        b.summary.printedAwbs = [];
      } else if (existingIndices.length > 0) {
        b.summary.printedIndices = existingIndices;
      }
    }
  });

  return batches;
};

/**
 * Get full Flipkart batch data by ID (summary, results, file URLs)
 */
export const getFlipkartProcessBatchById = async (userId, batchId) => {
  const batch = await prisma.flipkartProcessBatch.findFirst({
    where: {
      id: batchId,
      userId,
    },
  });

  if (batch && batch.summary && Array.isArray(batch.results)) {
    const batchAwbs = batch.results
      .map((r) => String(r.awb || "").trim())
      .filter((a) => a && a !== "N/A" && a !== "-");
    const batchOrderIds = batch.results
      .map((r) => String(r.orderId || "").trim())
      .filter((o) => o && o !== "N/A" && o !== "-");

    const orConditions = [{ batchId: batch.id }];
    if (batchAwbs.length > 0 || batchOrderIds.length > 0) {
      const unlinkedConditions = [];
      if (batchAwbs.length > 0)
        unlinkedConditions.push({ awb: { in: batchAwbs, mode: "insensitive" } });
      if (batchOrderIds.length > 0)
        unlinkedConditions.push({ orderId: { in: batchOrderIds, mode: "insensitive" } });
      orConditions.push({
        batchId: null,
        OR: unlinkedConditions,
      });
    }

    const actualPrints = await prisma.flipkartOrder.findMany({
      where: {
        userId,
        OR: orConditions,
      },
      select: { id: true, awb: true, orderId: true, batchId: true },
    });

    // Auto-link any matching unlinked legacy orders to this batchId
    const unlinkedToLink = actualPrints.filter((o) => !o.batchId).map((o) => o.id);
    if (unlinkedToLink.length > 0) {
      prisma.flipkartOrder
        .updateMany({
          where: { id: { in: unlinkedToLink } },
          data: { batchId: batch.id },
        })
        .catch((err) =>
          console.warn("Failed to auto-link unlinked flipkart orders to batch:", err)
        );
    }

    const printedAwbs = new Set(
      actualPrints
        .map((o) => String(o.awb || "").trim().toUpperCase())
        .filter((a) => a && a !== "N/A" && a !== "-")
    );
    const printedOrderIds = new Set(
      actualPrints
        .map((o) => String(o.orderId || "").trim().toUpperCase())
        .filter((o) => o && o !== "N/A" && o !== "-")
    );

    const existingIndices = Array.isArray(batch.summary?.printedIndices)
      ? batch.summary.printedIndices
      : [];
    const correctedIndices = new Set(existingIndices);

    batch.results.forEach((r) => {
      const rAwb = String(r.awb || "").trim().toUpperCase();
      const rOrderId = String(r.orderId || "").trim().toUpperCase();

      const hasAwbMatch = rAwb && rAwb !== "N/A" && rAwb !== "-" && printedAwbs.has(rAwb);
      const hasOrderMatch =
        rOrderId && rOrderId !== "N/A" && rOrderId !== "-" && printedOrderIds.has(rOrderId);

      if ((hasAwbMatch || hasOrderMatch) && typeof r.index === "number") {
        correctedIndices.add(r.index);
      }
    });

    batch.summary.printedCount = Math.max(actualPrints.length, correctedIndices.size);
    batch.summary.printedIndices = Array.from(correctedIndices);
    batch.summary.printedAwbs = Array.from(printedAwbs);
    batch.summary.printedOrderIds = Array.from(printedOrderIds);
  }

  return batch;
};

/**
 * Fast lookup of batch file paths for streaming/download (without heavy printed orders calculation)
 */
export const getFlipkartBatchFilePathsById = async (userId, batchId) => {
  return await prisma.flipkartProcessBatch.findFirst({
    where: {
      id: batchId,
      userId,
    },
    select: {
      id: true,
      pdfFileName: true,
      shippingLabelsPdfPath: true,
      taxInvoicesPdfPath: true,
      originalPdfPath: true,
    },
  });
};

/**
 * Update file URLs and paths for an existing Flipkart batch
 */
export const updateFlipkartBatchFiles = async (
  userId,
  batchId,
  fileUrls = {},
  filePaths = {}
) => {
  if (!batchId) return null;

  const updateData = {};
  if (fileUrls.shippingLabelsPdfUrl !== undefined)
    updateData.shippingLabelsPdfUrl = fileUrls.shippingLabelsPdfUrl;
  if (filePaths.shippingLabelsPdfPath !== undefined)
    updateData.shippingLabelsPdfPath = filePaths.shippingLabelsPdfPath;
  if (fileUrls.taxInvoicesPdfUrl !== undefined)
    updateData.taxInvoicesPdfUrl = fileUrls.taxInvoicesPdfUrl;
  if (filePaths.taxInvoicesPdfPath !== undefined)
    updateData.taxInvoicesPdfPath = filePaths.taxInvoicesPdfPath;
  if (fileUrls.originalPdfUrl !== undefined)
    updateData.originalPdfUrl = fileUrls.originalPdfUrl;
  if (filePaths.originalPdfPath !== undefined)
    updateData.originalPdfPath = filePaths.originalPdfPath;

  const updated = await prisma.flipkartProcessBatch.update({
    where: { id: batchId },
    data: updateData,
  });

  return updated;
};

/**
 * Update printed orders and count inside a Flipkart batch's summary JSON
 */
export const updateBatchPrintedOrders = async (userId, batchId) => {
  if (!batchId) return null;

  const batch = await prisma.flipkartProcessBatch.findFirst({
    where: {
      id: batchId,
      userId,
    },
  });

  if (!batch) return null;

  const batchAwbs = Array.isArray(batch.results)
    ? batch.results
      .map((r) => String(r.awb || "").trim())
      .filter((a) => a && a !== "N/A" && a !== "-")
    : [];
  const batchOrderIds = Array.isArray(batch.results)
    ? batch.results
      .map((r) => String(r.orderId || "").trim())
      .filter((o) => o && o !== "N/A" && o !== "-")
    : [];

  const orConditions = [{ batchId }];
  if (batchAwbs.length > 0 || batchOrderIds.length > 0) {
    const unlinkedConditions = [];
    if (batchAwbs.length > 0)
      unlinkedConditions.push({ awb: { in: batchAwbs, mode: "insensitive" } });
    if (batchOrderIds.length > 0)
      unlinkedConditions.push({ orderId: { in: batchOrderIds, mode: "insensitive" } });
    orConditions.push({
      batchId: null,
      OR: unlinkedConditions,
    });
  }

  const printedOrders = await prisma.flipkartOrder.findMany({
    where: {
      userId,
      OR: orConditions,
    },
    select: { id: true, orderId: true, awb: true, batchId: true },
  });

  const printedOrderIds = new Set();
  const printedAwbs = new Set();
  const existingIndices = Array.isArray(batch.summary?.printedIndices)
    ? batch.summary.printedIndices
    : [];
  const printedIndices = new Set(existingIndices);

  printedOrders.forEach((item) => {
    const orderId = String(item.orderId || "").trim().toUpperCase();
    const awb = String(item.awb || "").trim().toUpperCase();
    if (orderId && orderId !== "N/A" && orderId !== "-") printedOrderIds.add(orderId);
    if (awb && awb !== "N/A" && awb !== "-") printedAwbs.add(awb);
  });

  if (Array.isArray(batch.results)) {
    batch.results.forEach((r) => {
      const rAwb = String(r.awb || "").trim().toUpperCase();
      const rOrderId = String(r.orderId || "").trim().toUpperCase();

      const hasAwbMatch = rAwb && rAwb !== "N/A" && rAwb !== "-" && printedAwbs.has(rAwb);
      const hasOrderMatch =
        rOrderId && rOrderId !== "N/A" && rOrderId !== "-" && printedOrderIds.has(rOrderId);

      if ((hasAwbMatch || hasOrderMatch) && typeof r.index === "number") {
        printedIndices.add(r.index);
      }
    });
  }

  const currentSummary =
    typeof batch.summary === "object" && batch.summary !== null
      ? { ...batch.summary }
      : {};

  const updatedSummary = {
    ...currentSummary,
    printedCount: Math.max(printedIndices.size, printedOrders.length),
    printedOrderIds: Array.from(printedOrderIds),
    printedAwbs: Array.from(printedAwbs),
    printedIndices: Array.from(printedIndices),
  };

  const updated = await prisma.flipkartProcessBatch.update({
    where: { id: batch.id },
    data: { summary: updatedSummary },
  });

  return updated;
};

/**
 * Delete expired batches (older than 6:00 PM on 7th day) and clean physical files
 */
export const deleteExpiredFlipkartProcessBatches = async () => {
  const istNow = getIstDate(new Date());

  const expiredBatches = await prisma.flipkartProcessBatch.findMany({
    where: {
      expiresAt: { lte: istNow },
    },
    select: {
      id: true,
      shippingLabelsPdfPath: true,
      taxInvoicesPdfPath: true,
      originalPdfPath: true,
    },
  });

  if (!expiredBatches || expiredBatches.length === 0) {
    return { count: 0 };
  }

  const result = await prisma.flipkartProcessBatch.deleteMany({
    where: {
      expiresAt: { lte: istNow },
    },
  });

  for (const batch of expiredBatches) {
    const candidateDirs = new Set();
    try {
      candidateDirs.add(getFlipkartBatchDir(batch.id));
    } catch (e) { }
    candidateDirs.add(
      path.join(process.cwd(), "public", "uploads", "flipkart-batches", batch.id)
    );
    if (batch.shippingLabelsPdfPath) {
      candidateDirs.add(path.dirname(batch.shippingLabelsPdfPath));
    }

    let flipkartRootDir = null;
    try {
      flipkartRootDir = getFlipkartBatchRootDir();
    } catch (e) { }

    for (const dir of candidateDirs) {
      if (!isSafeBatchSubdir(dir, batch.id, flipkartRootDir, "flipkart-batches")) {
        console.warn(`[FlipkartBatch Cleanup] Skipped unsafe directory target for batch ${batch.id}:`, dir);
        continue;
      }
      try {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
          console.log(`[FlipkartBatch Cleanup] Deleted folder for batch: ${batch.id}`);
        }
      } catch (e) {
        console.warn(
          `[FlipkartBatch Cleanup] Failed to delete folder for batch ${batch.id}:`,
          e.message
        );
      }
    }
  }

  return result;
};

/**
 * Delete physical directories older than 24h with no DB record
 */
export const deleteOrphanedFlipkartBatchFolders = async () => {
  try {
    const rootDir = getFlipkartBatchRootDir();
    if (!fs.existsSync(rootDir)) return;

    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const dirs = fs.readdirSync(rootDir);

    let deletedCount = 0;
    for (const dirName of dirs) {
      if (!dirName.startsWith("batch_")) continue;

      const fullPath = path.join(rootDir, dirName);
      const stat = fs.statSync(fullPath);

      if (stat.isDirectory() && now - stat.mtimeMs > ONE_DAY_MS) {
        const batchRecord = await prisma.flipkartProcessBatch.findUnique({
          where: { id: dirName },
          select: { id: true },
        });

        if (!batchRecord) {
          fs.rmSync(fullPath, { recursive: true, force: true });
          console.log(`[FlipkartBatch Cleanup] Deleted ORPHANED folder: ${fullPath}`);
          deletedCount++;
        }
      }
    }
    return { count: deletedCount };
  } catch (err) {
    console.error("[FlipkartBatch Cleanup] Orphaned folder cleanup failed:", err);
    return { count: 0 };
  }
};

/**
 * Delete a specific Flipkart process batch and its associated printed orders by User ID.
 */
export const deleteFlipkartBatch = async (userId, batchId) => {
  const batch = await prisma.flipkartProcessBatch.findFirst({
    where: { id: batchId, userId },
    select: {
      id: true,
      shippingLabelsPdfPath: true,
      taxInvoicesPdfPath: true,
      originalPdfPath: true,
    },
  });

  if (!batch) {
    throw new Error("Batch not found or unauthorized");
  }

  const deletedOrdersResult = await prisma.flipkartOrder.deleteMany({
    where: {
      userId,
      batchId: batch.id,
    },
  });

  const candidateDirs = new Set();
  try {
    candidateDirs.add(getFlipkartBatchDir(batch.id));
  } catch (e) { }
  candidateDirs.add(
    path.join(process.cwd(), "public", "uploads", "flipkart-batches", batch.id)
  );
  if (batch.shippingLabelsPdfPath) {
    candidateDirs.add(path.dirname(batch.shippingLabelsPdfPath));
  }

  let flipkartRootDir = null;
  try {
    flipkartRootDir = getFlipkartBatchRootDir();
  } catch (e) { }

  for (const dir of candidateDirs) {
    if (!isSafeBatchSubdir(dir, batch.id, flipkartRootDir, "flipkart-batches")) {
      console.warn(`[FlipkartBatch Cleanup] Skipped unsafe directory target for batch ${batch.id}:`, dir);
      continue;
    }
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`[FlipkartBatch Cleanup] Deleted folder for batch: ${batch.id}`);
      }
    } catch (e) {
      console.warn(
        `[FlipkartBatch Cleanup] Failed to delete folder for batch ${batch.id}:`,
        e.message
      );
    }
  }

  await prisma.flipkartProcessBatch.delete({
    where: { id: batch.id },
  });

  return {
    success: true,
    deletedBatchId: batch.id,
    deletedOrdersCount: deletedOrdersResult?.count || 0,
  };
};

export function isSafeBatchSubdir(
  dirPath,
  batchId,
  rootDir,
  batchFolderName = "flipkart-batches",
  cwd = process.cwd()
) {
  if (!dirPath || typeof dirPath !== "string") return false;
  if (!batchId || typeof batchId !== "string" || !batchId.trim()) return false;

  const trimmed = dirPath.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return false;

  const resolvedCwd = path.resolve(cwd);
  const resolvedTarget = path.resolve(resolvedCwd, trimmed);
  const parsedTarget = path.parse(resolvedTarget);

  if (resolvedTarget === parsedTarget.root) return false;

  const normalize = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const targetNorm = normalize(resolvedTarget);
  const cwdNorm = normalize(resolvedCwd);

  if (cwdNorm === targetNorm) return false;
  const targetWithSep = targetNorm.endsWith(path.sep) ? targetNorm : targetNorm + path.sep;
  if (cwdNorm.startsWith(targetWithSep)) return false;

  const isStrictSubdir = (parentDir, childNorm) => {
    if (!parentDir || typeof parentDir !== "string") return false;
    const parentResolved = path.resolve(resolvedCwd, parentDir);
    const parentNorm = normalize(parentResolved);
    if (parentNorm === childNorm) return false;
    const parentWithSep = parentNorm.endsWith(path.sep) ? parentNorm : parentNorm + path.sep;
    return childNorm.startsWith(parentWithSep);
  };

  const localUploadsRoot = path.join(resolvedCwd, "public", "uploads", batchFolderName);
  if (rootDir && normalize(path.resolve(resolvedCwd, rootDir)) === targetNorm) return false;
  if (normalize(localUploadsRoot) === targetNorm) return false;

  const legacyWinRoot = `D:${path.sep}${batchFolderName}`;
  if (
    isStrictSubdir(rootDir, targetNorm) ||
    isStrictSubdir(localUploadsRoot, targetNorm) ||
    isStrictSubdir(legacyWinRoot, targetNorm) ||
    path.basename(resolvedTarget) === batchId
  ) {
    return true;
  }

  return false;
}
