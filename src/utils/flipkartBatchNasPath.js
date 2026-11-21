import path from "path";
import fs from "fs";

/**
 * Returns the configured NAS root directory for Flipkart batches.
 * Priority:
 * 1. NAS_FLIPKART_BATCHES_ROOT_PATH
 * 2. NAS_FLIPCART_BATCHES_ROOT_PATH
 * 3. NAS_BATCHES_ROOT_PATH
 * 4. Fallback: <project_root>/public/uploads/flipkart-batches
 */
export const getFlipkartBatchRootDir = () => {
  const isLocalWindows = process.platform === "win32";

  const configuredPath =
    process.env.NAS_FLIPKART_BATCHES_ROOT_PATH ||
    process.env.NAS_FLIPCART_BATCHES_ROOT_PATH ||
    process.env.NAS_BATCHES_ROOT_PATH ||
    process.env.NAS_FLIPCART_BATCH_PATH;

  if (configuredPath && configuredPath.trim() !== "") {
    const trimmed = configuredPath.trim();

    if (isLocalWindows && (trimmed.startsWith("/") || !fs.existsSync(trimmed))) {
      return path.resolve(process.cwd(), "public", "uploads", "flipkart-batches");
    }

    return path.resolve(trimmed);
  }

  return path.resolve(process.cwd(), "public", "uploads", "flipkart-batches");
};

// Backwards-compatible alias
export const getFlipcartBatchRootDir = getFlipkartBatchRootDir;

/**
 * Returns and ensures the folder for a specific batch inside the Flipkart batches root.
 * E.g., /flipkart-batches/<batchId> or D:\flipkart-batches\<batchId>
 */
export const getFlipkartBatchDir = (batchId) => {
  if (!batchId) {
    throw new Error("batchId is required to resolve batch directory");
  }

  const safeBatchId = String(batchId).replace(/[^a-zA-Z0-9_-]/g, "");
  const rootDir = getFlipkartBatchRootDir();
  const batchDir = path.join(rootDir, safeBatchId);

  try {
    if (!fs.existsSync(batchDir)) {
      fs.mkdirSync(batchDir, { recursive: true });
    }
    return batchDir;
  } catch (err) {
    if (err.code !== "EEXIST") {
      console.warn(`[FlipkartBatch NAS] Failed to access/create NAS directory (${batchDir}): ${err.message}. Using fallback.`);
    } else {
      return batchDir;
    }

    // Tier 1 Fallback: Check D:\flipkart-batches
    try {
      const driveDFallback = path.join("D:\\flipkart-batches", safeBatchId);
      if (!fs.existsSync(driveDFallback)) {
        fs.mkdirSync(driveDFallback, { recursive: true });
      }
      return driveDFallback;
    } catch (e) {
      if (e.code === "EEXIST") return path.join("D:\\flipkart-batches", safeBatchId);
      console.warn(`[FlipkartBatch NAS Tier 1] Fallback failed:`, e.message);
      // Tier 2 Fallback: Local project uploads directory
      const localDir = path.resolve(process.cwd(), "public", "uploads", "flipkart-batches", safeBatchId);
      if (!fs.existsSync(localDir)) {
        fs.mkdirSync(localDir, { recursive: true });
      }
      return localDir;
    }
  }
};

// Backwards-compatible alias
export const getFlipcartBatchDir = getFlipkartBatchDir;

/**
 * Helper to resolve a batch file path, checking its existence and providing
 * fallback options.
 */
export const resolveBatchFilePath = (storedPath, batchId, defaultFileName) => {
  if (storedPath && fs.existsSync(storedPath)) {
    return storedPath;
  }

  const safeBatchId = batchId ? String(batchId).replace(/[^a-zA-Z0-9_-]/g, "") : "";
  const fileName = storedPath ? path.basename(storedPath) : defaultFileName;

  if (safeBatchId && fileName) {
    try {
      const rootDir = getFlipkartBatchRootDir();
      const candidatePath = path.join(rootDir, safeBatchId, fileName);
      if (fs.existsSync(candidatePath)) {
        return candidatePath;
      }
    } catch (e) {
      console.warn("[FlipkartBatch NAS] resolve fallback 1 error:", e.message);
    }

    try {
      const driveDCandidate = path.join("D:\\flipkart-batches", safeBatchId, fileName);
      if (fs.existsSync(driveDCandidate)) {
        return driveDCandidate;
      }
    } catch (e) {
      console.warn("[FlipkartBatch NAS] resolve fallback 2 error:", e.message);
    }

    try {
      const legacyCandidate = path.join(process.cwd(), "public", "uploads", "flipkart-batches", safeBatchId, fileName);
      if (fs.existsSync(legacyCandidate)) {
        return legacyCandidate;
      }
    } catch (e) {
      console.warn("[FlipkartBatch NAS] resolve fallback 3 error:", e.message);
    }
  }

  return storedPath;
};
