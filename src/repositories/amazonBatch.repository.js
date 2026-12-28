import { ensureProcessingReport, startRun, finishPrintedBatch } from "../services/amazonProcessingReport.service.js";
import prisma from "../config/prisma.js";
import fs from "fs";
import path from "path";
import { getAmazonBatchDir, getAmazonBatchRootDir } from "../utils/amazonBatchNasPath.js";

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
 * Example: if created on Sept 14 (at any time), 7th day is Sept 21 at 18:00:00.
 */
export const calculateSeventhDay6Pm = (createdAt = new Date()) => {
  const year = createdAt.getUTCFullYear();
  const month = createdAt.getUTCMonth();
  const day = createdAt.getUTCDate() + 7;
  return new Date(Date.UTC(year, month, day, 18, 0, 0, 0));
};

/**
 * Save a newly processed Amazon batch
 */
export const createAmazonProcessBatch = async ({
  userId,
  staffId = userId,
  receivedAt,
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

  const totalOrders = Number(summary?.totalZplLabels || summary?.totalPdfOrders || (Array.isArray(results) ? results.length : 0));
  const matchedCount = Number(summary?.matchedCount || 0);
  const mismatchCount = Number(summary?.mismatchCount || 0);
  const matchPercentage = Number(summary?.matchPercentage || 0);

  const data = {
      userId,
      batchNumber: batchNumber || `BATCH-${istNow.toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`,
      batchDate: batchDate ? getIstDate(new Date(batchDate)) : istNow,
      totalOrders,
      matchedCount,
      mismatchCount,
      matchPercentage,
      pdfFileName: summary?.pdfFileName || null,
      zplFileName: summary?.zplFileName || null,
      summary: summary || {},
      results: Array.isArray(results) ? results : [],
      combinedPdfPath: filePaths.combinedPdfPath || null,
      combinedPdfUrl: fileUrls.combinedPdfUrl || null,
      zplPdfPath: filePaths.zplPdfPath || null,
      zplPdfUrl: fileUrls.zplPdfUrl || null,
      originalPdfPath: filePaths.originalPdfPath || null,
      originalPdfUrl: fileUrls.originalPdfUrl || null,
      unmatchedPdfPath: filePaths.unmatchedPdfPath || null,
      unmatchedPdfUrl: fileUrls.unmatchedPdfUrl || null,
      unmatchedZplPdfPath: filePaths.unmatchedZplPdfPath || null,
      unmatchedZplPdfUrl: fileUrls.unmatchedZplPdfUrl || null,
      createdAt: istNow,
      updatedAt: istNow,
      expiresAt,
  };
  await ensureProcessingReport();
  return prisma.$transaction(async (tx) => {
    const batch = await tx.amazonProcessBatch.create({ data });
    await startRun(tx, batch, staffId, now, receivedAt);
    return batch;
  });
};

/**
 * Get Amazon batches history for the last 7 days (active until 6:00 PM on 7th day)
 */
export const getAmazonProcessBatchesHistory = async (userId, days = 7, options = {}) => {
  const istNow = getIstDate(new Date());
  const includeResults = Boolean(options?.includeResults);

  const batches = await prisma.amazonProcessBatch.findMany({
    where: {
      userId,
      expiresAt: { gt: istNow },
    },
    select: {
      id: true,
      batchNumber: true,
      batchDate: true,
      totalOrders: true,
      matchedCount: true,
      mismatchCount: true,
      matchPercentage: true,
      pdfFileName: true,
      zplFileName: true,
      summary: true,
      ...(includeResults ? { results: true } : {}),
      combinedPdfUrl: true,
      zplPdfUrl: true,
      originalPdfUrl: true,
      unmatchedPdfUrl: true,
      unmatchedZplPdfUrl: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  // Dynamically correct tainted JSON summary data using the strict AmazonOrder table truth
  const batchIds = batches.map(b => b.id);
  const printedOrders = await prisma.amazonOrder.findMany({
    where: { userId, batchId: { in: batchIds } },
    select: { batchId: true, orderId: true, awb: true }
  });

  const printsByBatch = {};
  printedOrders.forEach(o => {
    if (o.batchId) {
      if (!printsByBatch[o.batchId]) printsByBatch[o.batchId] = [];
      printsByBatch[o.batchId].push(o);
    }
  });

  batches.forEach(b => {
    const actualPrints = printsByBatch[b.id] || [];
    if (b.summary) {
      b.summary.printedCount = actualPrints.length;
      b.summary.printedIndices = Array.from({ length: actualPrints.length }, (_, i) => i);
      
      if (actualPrints.length === 0) {
        b.summary.printedOrderIds = [];
        b.summary.printedAwbs = [];
      }
    }

    if (includeResults && Array.isArray(b.results)) {
      b.results = b.results.map((item) => ({
        orderNumber: item?.orderNumber,
        awb: item?.awb,
        asin: item?.asin,
        sellerSku: item?.sellerSku,
        pdfInvoice: item?.pdfInvoice,
        zplInvoice: item?.zplInvoice,
        customer: item?.customer,
        items: Array.isArray(item?.items)
          ? item.items.map((it) => ({ asin: it?.asin, sku: it?.sku }))
          : undefined,
      }));
    }
  });

  return batches;
};

/**
 * Get full Amazon batch data by ID (summary, results, file URLs)
 */
export const getAmazonProcessBatchById = async (userId, batchId) => {
  const batch = await prisma.amazonProcessBatch.findFirst({
    where: {
      id: batchId,
      userId,
    },
  });

  if (batch && batch.summary && Array.isArray(batch.results)) {
    // 1. Fetch orders strictly for this batch, plus any matching unlinked (batchId: null) candidate prints for this user
    const batchAwbs = batch.results
      .map((r) => (r.awb || "").trim())
      .filter((a) => a && a !== "N/A" && a !== "-");
    const batchOrderIds = batch.results
      .map((r) => (r.orderNumber || r.orderId || "").trim())
      .filter((o) => o && o !== "N/A" && o !== "-");

    const orConditions = [{ batchId: batch.id }];
    if (batchAwbs.length > 0 || batchOrderIds.length > 0) {
      const unlinkedConditions = [];
      if (batchAwbs.length > 0) unlinkedConditions.push({ awb: { in: batchAwbs, mode: "insensitive" } });
      if (batchOrderIds.length > 0) unlinkedConditions.push({ orderId: { in: batchOrderIds, mode: "insensitive" } });
      orConditions.push({
        batchId: null,
        OR: unlinkedConditions,
      });
    }

    const actualPrints = await prisma.amazonOrder.findMany({
      where: {
        userId,
        OR: orConditions,
      },
      select: { id: true, awb: true, orderId: true, batchId: true },
    });

    // Auto-link any matching unlinked legacy orders to this batchId in background
    const unlinkedToLink = actualPrints.filter((o) => !o.batchId).map((o) => o.id);
    if (unlinkedToLink.length > 0) {
      prisma.amazonOrder
        .updateMany({
          where: { id: { in: unlinkedToLink } },
          data: { batchId: batch.id },
        })
        .catch((err) => console.warn("Failed to auto-link unlinked amazon orders to batch:", err));
    }

    const printedAwbs = new Set(
      actualPrints
        .map((o) => (o.awb || "").trim().toUpperCase())
        .filter((a) => a && a !== "N/A" && a !== "-")
    );
    const printedOrderIds = new Set(
      actualPrints
        .map((o) => (o.orderId || "").trim().toUpperCase())
        .filter((o) => o && o !== "N/A" && o !== "-")
    );

    // Retain existing summary indices so historical prints are never dropped
    const existingIndices = Array.isArray(batch.summary?.printedIndices) ? batch.summary.printedIndices : [];
    const correctedIndices = new Set(existingIndices);

    batch.results.forEach((r) => {
      const rAwb = (r.awb || "").trim().toUpperCase();
      const rOrderId = (r.orderNumber || r.orderId || "").trim().toUpperCase();

      const hasAwbMatch = rAwb && rAwb !== "N/A" && rAwb !== "-" && printedAwbs.has(rAwb);
      const hasOrderMatch = rOrderId && rOrderId !== "N/A" && rOrderId !== "-" && printedOrderIds.has(rOrderId);

      if ((hasAwbMatch || ((!rAwb || rAwb === "N/A" || rAwb === "-") && hasOrderMatch)) && typeof r.index === "number") {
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
 * Update file URLs and paths for an existing Amazon batch
 */
export const updateAmazonBatchFiles = async (userId, batchId, fileUrls = {}, filePaths = {}) => {
  if (!batchId) return null;

  const updateData = {};
  if (fileUrls.combinedPdfUrl !== undefined) updateData.combinedPdfUrl = fileUrls.combinedPdfUrl;
  if (filePaths.combinedPdfPath !== undefined) updateData.combinedPdfPath = filePaths.combinedPdfPath;
  if (fileUrls.zplPdfUrl !== undefined) updateData.zplPdfUrl = fileUrls.zplPdfUrl;
  if (filePaths.zplPdfPath !== undefined) updateData.zplPdfPath = filePaths.zplPdfPath;
  if (fileUrls.originalPdfUrl !== undefined) updateData.originalPdfUrl = fileUrls.originalPdfUrl;
  if (filePaths.originalPdfPath !== undefined) updateData.originalPdfPath = filePaths.originalPdfPath;
  if (fileUrls.unmatchedPdfUrl !== undefined) updateData.unmatchedPdfUrl = fileUrls.unmatchedPdfUrl;
  if (filePaths.unmatchedPdfPath !== undefined) updateData.unmatchedPdfPath = filePaths.unmatchedPdfPath;
  if (fileUrls.unmatchedZplPdfUrl !== undefined) updateData.unmatchedZplPdfUrl = fileUrls.unmatchedZplPdfUrl;
  if (filePaths.unmatchedZplPdfPath !== undefined) updateData.unmatchedZplPdfPath = filePaths.unmatchedZplPdfPath;

  const updated = await prisma.amazonProcessBatch.update({
    where: { id: batchId },
    data: updateData,
  });

  return updated;
};

/**
 * Update printed orders and count inside an Amazon batch's summary JSON
 */
export const updateBatchPrintedOrders = async (userId, batchId, staffId) => {
  if (!batchId) return null;

  const batch = await prisma.amazonProcessBatch.findFirst({
    where: {
      id: batchId,
      userId,
    },
  });

  if (!batch) return null;

  // 1. Strictly filter the database by batchId, plus any matching unlinked orders for this user
  const batchAwbs = Array.isArray(batch.results)
    ? batch.results.map((r) => (r.awb || "").trim()).filter((a) => a && a !== "N/A" && a !== "-")
    : [];
  const batchOrderIds = Array.isArray(batch.results)
    ? batch.results.map((r) => (r.orderNumber || r.orderId || "").trim()).filter((o) => o && o !== "N/A" && o !== "-")
    : [];

  const orConditions = [{ batchId }];
  if (batchAwbs.length > 0 || batchOrderIds.length > 0) {
    const unlinkedConditions = [];
    if (batchAwbs.length > 0) unlinkedConditions.push({ awb: { in: batchAwbs, mode: "insensitive" } });
    if (batchOrderIds.length > 0) unlinkedConditions.push({ orderId: { in: batchOrderIds, mode: "insensitive" } });
    orConditions.push({
      batchId: null,
      OR: unlinkedConditions,
    });
  }

  const printedOrders = await prisma.amazonOrder.findMany({
    where: {
      userId,
      OR: orConditions,
    },
    select: { id: true, orderId: true, awb: true, batchId: true },
  });

  // Auto-link any matching unlinked legacy orders to this batchId
  const unlinkedToLink = printedOrders.filter((o) => !o.batchId).map((o) => o.id);
  if (unlinkedToLink.length > 0) {
    prisma.amazonOrder
      .updateMany({
        where: { id: { in: unlinkedToLink } },
        data: { batchId },
      })
      .catch((err) => console.warn("Failed to auto-link unlinked amazon orders to batch:", err));
  }

  const printedOrderIds = new Set();
  const printedAwbs = new Set();
  const existingIndices = Array.isArray(batch.summary?.printedIndices) ? batch.summary.printedIndices : [];
  const printedIndices = new Set(existingIndices);

  printedOrders.forEach((item) => {
    const orderId = (item.orderId || "").trim().toUpperCase();
    const awb = (item.awb || "").trim().toUpperCase();
    if (orderId && orderId !== "N/A" && orderId !== "-") printedOrderIds.add(orderId);
    if (awb && awb !== "N/A" && awb !== "-") printedAwbs.add(awb);
  });

  if (Array.isArray(batch.results)) {
    batch.results.forEach((r) => {
      const rAwb = (r.awb || "").trim().toUpperCase();
      const rOrderId = (r.orderNumber || r.orderId || "").trim().toUpperCase();

      const hasAwbMatch = rAwb && rAwb !== "N/A" && rAwb !== "-" && printedAwbs.has(rAwb);
      const hasOrderMatch = rOrderId && rOrderId !== "N/A" && rOrderId !== "-" && printedOrderIds.has(rOrderId);

      if ((hasAwbMatch || ((!rAwb || rAwb === "N/A" || rAwb === "-") && hasOrderMatch)) && typeof r.index === "number") {
        printedIndices.add(r.index);
      }
    });
  }

  const currentSummary = typeof batch.summary === "object" && batch.summary !== null ? { ...batch.summary } : {};

  const updatedSummary = {
    ...currentSummary,
    printedCount: Math.max(printedIndices.size, printedOrders.length),
    printedOrderIds: Array.from(printedOrderIds),
    printedAwbs: Array.from(printedAwbs),
    printedIndices: Array.from(printedIndices),
  };

  await ensureProcessingReport();
  return prisma.$transaction(async tx => {
    const updated = await tx.amazonProcessBatch.update({
      where: { id: batch.id },
      data: { summary: updatedSummary },
    });
    await finishPrintedBatch(tx, userId, batch.id, staffId, batch.results, printedIndices);
    return updated;
  });
};

/**
 * Delete expired batches (older than 6:00 PM on 7th day) and clean physical files
 */
export const deleteExpiredAmazonProcessBatches = async () => {
  const istNow = getIstDate(new Date());

  // 1. Find all expired batches
  const expiredBatches = await prisma.amazonProcessBatch.findMany({
    where: {
      expiresAt: { lte: istNow },
    },
    select: {
      id: true,
      combinedPdfPath: true,
      zplPdfPath: true,
      originalPdfPath: true,
      unmatchedPdfPath: true,
      unmatchedZplPdfPath: true,
    },
  });

  if (!expiredBatches || expiredBatches.length === 0) {
    return { count: 0 };
  }

  // 2. Delete database records FIRST to prevent ghost records
  const result = await prisma.amazonProcessBatch.deleteMany({
    where: {
      expiresAt: { lte: istNow },
    },
  });

  // 3. Delete physical directories from filesystem (NAS root and legacy local paths)
  for (const batch of expiredBatches) {
    const candidateDirs = new Set();
    try {
      candidateDirs.add(getAmazonBatchDir(batch.id));
    } catch (e) {}
    candidateDirs.add(path.join(process.cwd(), "public", "uploads", "amazon-batches", batch.id));
    if (batch.combinedPdfPath) {
      candidateDirs.add(path.dirname(batch.combinedPdfPath));
    }

    let amazonRootDir = null;
    try {
      amazonRootDir = getAmazonBatchRootDir();
    } catch (e) {}

    for (const dir of candidateDirs) {
      if (!isSafeBatchSubdir(dir, batch.id, amazonRootDir, "amazon-batches")) {
        console.warn(`[AmazonBatch Cleanup] Skipped unsafe directory target for batch ${batch.id}:`, dir);
        continue;
      }
      try {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
          console.log(`[AmazonBatch Cleanup] Deleted folder for batch: ${batch.id}`); // Redacted full path
        }
      } catch (e) {
        console.warn(`[AmazonBatch Cleanup] Failed to delete folder for batch ${batch.id}:`, e.message); // Added .message
      }
    }
  }

  return result;
};

/**
 * Delete physical directories on NAS/disk that are older than 24h and have no matching DB record.
 * This cleans up orphaned chunks from failed uploads.
 */
export const deleteOrphanedAmazonBatchFolders = async () => {
  try {
    const rootDir = getAmazonBatchRootDir(); // Gets the root directory
    if (!fs.existsSync(rootDir)) return;

    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const dirs = fs.readdirSync(rootDir);

    let deletedCount = 0;
    for (const dirName of dirs) {
      if (!dirName.startsWith("batch_")) continue; // Only check batch folders

      const fullPath = path.join(rootDir, dirName);
      const stat = fs.statSync(fullPath);

      if (stat.isDirectory() && (now - stat.mtimeMs) > ONE_DAY_MS) {
        // Check if a DB record exists
        const batchRecord = await prisma.amazonProcessBatch.findUnique({
          where: { id: dirName },
          select: { id: true }
        });

        if (!batchRecord) {
          // Orphaned folder older than 24h, safe to delete
          fs.rmSync(fullPath, { recursive: true, force: true });
          console.log(`[AmazonBatch Cleanup] Deleted ORPHANED folder: ${fullPath}`);
          deletedCount++;
        }
      }
    }
    return { count: deletedCount };
  } catch (err) {
    console.error("[AmazonBatch Cleanup] Orphaned folder cleanup failed:", err);
    return { count: 0 };
  }
};

/**
 * Delete a specific Amazon process batch and its associated printed orders by User ID.
 * Cleans up files from the filesystem.
 */
export const deleteAmazonBatch = async (userId, batchId) => {
  // 1. Find the batch and verify ownership
  const batch = await prisma.amazonProcessBatch.findFirst({
    where: { id: batchId, userId },
    select: {
      id: true,
      results: true,
      summary: true,
      combinedPdfPath: true,
      zplPdfPath: true,
      originalPdfPath: true,
      unmatchedPdfPath: true,
      unmatchedZplPdfPath: true,
    },
  });

  if (!batch) {
    throw new Error("Batch not found or unauthorized");
  }

  // 2. Collect orderIds from this batch and exclude any orderId still present in other batches of this user
  const batchOrderIdsSet = new Set();
  const collectOrderId = (val) => {
    const clean = String(val || "").trim();
    if (clean && clean.toUpperCase() !== "N/A" && clean !== "-") {
      batchOrderIdsSet.add(clean);
    }
  };

  if (Array.isArray(batch.summary?.saasOrderIds)) {
    for (const id of batch.summary.saasOrderIds) {
      collectOrderId(id);
    }
  }

  const fallbackPairs = [];
  const seenFallbackKeys = new Set();
  if (Array.isArray(batch.results)) {
    for (const item of batch.results) {
      collectOrderId(item?.orderNumber || item?.orderId);
      const cust = String(item?.customer || "").trim();
      const sku = String(item?.sellerSku || "").trim();
      if (cust && cust !== "N/A" && cust !== "-" && sku && sku !== "N/A" && sku !== "-") {
        const key = `${cust.toUpperCase()}__${sku.toUpperCase()}`;
        if (!seenFallbackKeys.has(key)) {
          seenFallbackKeys.add(key);
          fallbackPairs.push({ shipToName: cust, sku });
        }
      }
    }
  }

  const batchPrintedOrders = await prisma.amazonOrder.findMany({
    where: { userId, batchId: batch.id },
    select: { orderId: true },
  });
  for (const ord of batchPrintedOrders) {
    collectOrderId(ord?.orderId);
  }

  const remainingBatches = await prisma.amazonProcessBatch.findMany({
    where: { userId, id: { not: batch.id } },
    select: { results: true, summary: true },
  });
  const sharedOrderIds = new Set();
  for (const other of remainingBatches) {
    if (Array.isArray(other.summary?.saasOrderIds)) {
      for (const id of other.summary.saasOrderIds) {
        const clean = String(id || "").trim();
        if (clean) sharedOrderIds.add(clean);
      }
    }
    if (Array.isArray(other.results)) {
      for (const item of other.results) {
        const clean = String(item?.orderNumber || item?.orderId || "").trim();
        if (clean) sharedOrderIds.add(clean);
      }
    }
  }

  const saasOrderIds = Array.from(batchOrderIdsSet).filter(
    (id) => !sharedOrderIds.has(id)
  );

  // 3. Delete associated printed Amazon Orders strictly belonging to this batch (restricted to this user)
  const deletedOrdersResult = await prisma.amazonOrder.deleteMany({
    where: {
      userId,
      batchId: batch.id,
    },
  });

  // 4. Delete physical directories from filesystem
  const candidateDirs = new Set();
  try {
    candidateDirs.add(getAmazonBatchDir(batch.id));
  } catch (e) {}
  candidateDirs.add(path.join(process.cwd(), "public", "uploads", "amazon-batches", batch.id));
  if (batch.combinedPdfPath) {
    candidateDirs.add(path.dirname(batch.combinedPdfPath));
  }

  let amazonRootDir = null;
  try {
    amazonRootDir = getAmazonBatchRootDir();
  } catch (e) {}

  for (const dir of candidateDirs) {
    if (!isSafeBatchSubdir(dir, batch.id, amazonRootDir, "amazon-batches")) {
      console.warn(`[AmazonBatch Cleanup] Skipped unsafe directory target for batch ${batch.id}:`, dir);
      continue;
    }
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`[AmazonBatch Cleanup] Deleted folder for batch: ${batch.id}`);
      }
    } catch (e) {
      console.warn(`[AmazonBatch Cleanup] Failed to delete folder for batch ${batch.id}:`, e.message);
    }
  }

  // 5. Delete the batch record
  await prisma.amazonProcessBatch.delete({
    where: { id: batch.id }, // id is unique, but we already verified ownership above
  });

  return {
    success: true,
    deletedBatchId: batch.id,
    deletedOrdersCount: deletedOrdersResult?.count || 0,
    saasOrderIds,
    fallbackPairs,
  };
};

export function isSafeBatchSubdir(
  dirPath,
  batchId,
  rootDir,
  batchFolderName = "amazon-batches",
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

