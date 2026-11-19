import path from "path";
import fs from "fs";

/**
 * Returns the configured NAS root directory for Flipcart batches.
 * Priority:
 * 1. NAS_FLIPCART_BATCHES_ROOT_PATH
 * 2. NAS_BATCHES_ROOT_PATH
 * 3. Fallback: <project_root>/public/uploads/flipcart-batches
 */
export const getFlipcartBatchRootDir = () => {
  const isLocalWindows = process.platform === "win32";

  const configuredPath =
    process.env.NAS_FLIPCART_BATCHES_ROOT_PATH ||
    process.env.NAS_BATCHES_ROOT_PATH ||
    process.env.NAS_FLIPCART_BATCH_PATH;

  if (configuredPath && configuredPath.trim() !== "") {
    const trimmed = configuredPath.trim();

    if (isLocalWindows && (trimmed.startsWith("/") || !fs.existsSync(trimmed))) {
      return path.resolve(process.cwd(), "public", "uploads", "flipcart-batches");
    }

    return path.resolve(trimmed);
  }

  return path.resolve(process.cwd(), "public", "uploads", "flipcart-batches");
};

/**
 * Returns and ensures the folder for a specific batch inside the Flipcart batches root.
 * E.g., /flipcart-batches/<batchId> or D:\flipcart-batches\<batchId>
 */
export const getFlipcartBatchDir = (batchId) => {
  if (!batchId) {
    throw new Error("batchId is required to resolve batch directory");
  }

  const safeBatchId = String(batchId).replace(/[^a-zA-Z0-9_-]/g, "");
  const rootDir = getFlipcartBatchRootDir();
  const batchDir = path.join(rootDir, safeBatchId);

  try {
    if (!fs.existsSync(batchDir)) {
      fs.mkdirSync(batchDir, { recursive: true });
    }
    return batchDir;
  } catch (err) {
    if (err.code !== "EEXIST") {
      console.warn(`[FlipcartBatch NAS] Failed to access/create NAS directory (${batchDir}): ${err.message}. Using fallback.`);
    } else {
      return batchDir;
    }

    // Tier 1 Fallback: Check D:\flipcart-batches
    try {
      const driveDFallback = path.join("D:\\flipcart-batches", safeBatchId);
      if (!fs.existsSync(driveDFallback)) {
        fs.mkdirSync(driveDFallback, { recursive: true });
      }
      return driveDFallback;
    } catch (e) {
      if (e.code === "EEXIST") return path.join("D:\\flipcart-batches", safeBatchId);
      console.warn(`[FlipcartBatch NAS Tier 1] Fallback failed:`, e.message);
      // Tier 2 Fallback: Local project uploads directory
      const localDir = path.resolve(process.cwd(), "public", "uploads", "flipcart-batches", safeBatchId);
      if (!fs.existsSync(localDir)) {
        fs.mkdirSync(localDir, { recursive: true });
      }
      return localDir;
    }
  }
};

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
      const rootDir = getFlipcartBatchRootDir();
      const candidatePath = path.join(rootDir, safeBatchId, fileName);
      if (fs.existsSync(candidatePath)) {
        return candidatePath;
      }
    } catch (e) {
      console.warn("[FlipcartBatch NAS] resolve fallback 1 error:", e.message);
    }

    try {
      const driveDCandidate = path.join("D:\\flipcart-batches", safeBatchId, fileName);
      if (fs.existsSync(driveDCandidate)) {
        return driveDCandidate;
      }
    } catch (e) {
      console.warn("[FlipcartBatch NAS] resolve fallback 2 error:", e.message);
    }

    try {
      const legacyCandidate = path.join(process.cwd(), "public", "uploads", "flipcart-batches", safeBatchId, fileName);
      if (fs.existsSync(legacyCandidate)) {
        return legacyCandidate;
      }
    } catch (e) {
      console.warn("[FlipcartBatch NAS] resolve fallback 3 error:", e.message);
    }
  }

  return storedPath;
};
