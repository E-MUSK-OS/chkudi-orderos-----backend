import fs from "fs";
import path from "path";

/**
 * Canonical product image root on NAS.
 */
export const PRIMARY_PRODUCT_IMAGE_ROOT = "/mnt/qnap-vms/product-image";

/**
 * Supported image extensions for product images.
 */
export const SUPPORTED_IMAGE_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".svg",
  ".avif",
];

/**
 * Sanitizes a path segment (user name, SKU, color) to prevent directory traversal and invalid chars.
 */
export const sanitizeFileName = (str) => {
  return String(str || "")
    .trim()
    .replace(/[^a-zA-Z0-9-_]/g, "_");
};

/**
 * Returns the root directory for product images on the NAS.
 * Always resolves to /mnt/qnap-vms/product-image.
 * Does NOT derive from NAS_ROOT_PATH.
 * Does NOT depend on NAS_PRODUCT_IMAGE_ROOT_PATH being changed or added to .env.
 */
export const getProductImageRoot = () => {
  const custom = process.env.NAS_PRODUCT_IMAGE_ROOT_PATH;
  if (custom && typeof custom === "string" && custom.trim().length > 0 && custom.trim() !== "undefined") {
    return custom.trim();
  }
  return PRIMARY_PRODUCT_IMAGE_ROOT;
};

/**
 * Returns the target storage directory on NAS for a given user and master SKU.
 * Format: /mnt/qnap-vms/product-image/<userName>/<masterSku>
 * If NAS directory is inaccessible (e.g. dev environment or unmounted NAS),
 * logs a clear warning and falls back to public/uploads/nas/product-image/...
 */
export const getProductImageDir = async (userName, masterSku) => {
  const cleanUser = sanitizeFileName(userName) || "default";
  const cleanSku = sanitizeFileName(masterSku) || "unknown_sku";

  const primaryRoot = getProductImageRoot();
  const nasTargetDir = path.resolve(primaryRoot, cleanUser, cleanSku);

  // Check if primary NAS root or its mount point is accessible before creating directory
  const mountBase = path.dirname(primaryRoot);
  const isNasMountAccessible = fs.existsSync(primaryRoot) || fs.existsSync(mountBase);

  if (isNasMountAccessible) {
    try {
      await fs.promises.mkdir(nasTargetDir, { recursive: true });
      await fs.promises.access(nasTargetDir, fs.constants.W_OK);
      return nasTargetDir;
    } catch (err) {
      console.warn(
        `[ProductImage] WARNING: Primary NAS directory "${nasTargetDir}" is inaccessible or failed (${err.message}). Using local storage fallback.`
      );
    }
  } else {
    console.warn(
      `[ProductImage] WARNING: Primary NAS root/mount "${primaryRoot}" is not accessible on this system. Using local storage fallback.`
    );
  }

  // Local fallback storage (only when primary NAS is unavailable/inaccessible)
  const fallbackDir = path.resolve(process.cwd(), "public", "uploads", "nas", "product-image", cleanUser, cleanSku);
  await fs.promises.mkdir(fallbackDir, { recursive: true });
  console.warn(
    `[ProductImage] NOTE: Using local fallback path: "${fallbackDir}". Files saved here are NOT on the production NAS!`
  );
  return fallbackDir;
};

/**
 * Finds an existing image file for a given masterSku and color.
 * Searches primary NAS location under /mnt/qnap-vms/product-image first,
 * then checks local fallback if needed.
 * Optionally matches a specific angle or filename.
 */
export const findProductImageFile = async (masterSku, color, preferredUserName = null, requestedFileName = null) => {
  const cleanSku = sanitizeFileName(masterSku);
  const cleanColor = sanitizeFileName(color).toLowerCase();
  const cleanFilename = requestedFileName ? path.basename(requestedFileName) : null;
  if (!cleanSku) return null;

  const matchFile = (fileName) => {
    const ext = path.extname(fileName).toLowerCase();
    if (!SUPPORTED_IMAGE_EXTENSIONS.includes(ext)) return false;
    if (cleanFilename) {
      return fileName.toLowerCase() === cleanFilename.toLowerCase();
    }
    const base = path.parse(fileName).name.toLowerCase();
    return base === cleanColor || base === `${cleanColor}_1` || base.startsWith(`${cleanColor}_`);
  };

  const searchRoots = [];
  const primaryRoot = getProductImageRoot();
  if (primaryRoot) {
    searchRoots.push(primaryRoot);
  }
  searchRoots.push(path.resolve(process.cwd(), "public", "uploads", "nas", "product-image"));

  for (const root of searchRoots) {
    try {
      if (!fs.existsSync(root)) continue;

      // 1. Check preferred user first if provided
      if (preferredUserName) {
        const cleanUser = sanitizeFileName(preferredUserName);
        const userSkuDir = path.join(root, cleanUser, cleanSku);
        if (fs.existsSync(userSkuDir)) {
          const files = await fs.promises.readdir(userSkuDir);
          const matched = files.find(matchFile);
          if (matched) return path.join(userSkuDir, matched);
        }
      }

      // 2. Scan all user directories under root (cross-user lookup)
      const userDirs = await fs.promises.readdir(root, { withFileTypes: true });
      for (const dirent of userDirs) {
        if (!dirent.isDirectory()) continue;
        const skuDir = path.join(root, dirent.name, cleanSku);
        if (fs.existsSync(skuDir)) {
          const files = await fs.promises.readdir(skuDir);
          const matched = files.find(matchFile);
          if (matched) return path.join(skuDir, matched);
        }
      }
    } catch {
      // Continue searching next root
    }
  }

  return null;
};

/**
 * Finds all product images and angle variations for a given masterSku across all users.
 * Returns an object containing primaryByColor and galleryByColor (all angle files per color).
 */
export const findAllProductImagesForSku = async (masterSku) => {
  const cleanSku = sanitizeFileName(masterSku);
  if (!cleanSku) return { primaryByColor: {}, galleryByColor: {} };

  const primaryByColor = {};
  const galleryByColor = {};
  const searchRoots = [];
  const primaryRoot = getProductImageRoot();
  if (primaryRoot) {
    searchRoots.push(primaryRoot);
  }
  searchRoots.push(path.resolve(process.cwd(), "public", "uploads", "nas", "product-image"));

  for (const root of searchRoots) {
    try {
      if (!fs.existsSync(root)) continue;
      const userDirs = await fs.promises.readdir(root, { withFileTypes: true });
      for (const dirent of userDirs) {
        if (!dirent.isDirectory()) continue;
        const skuDir = path.join(root, dirent.name, cleanSku);
        if (fs.existsSync(skuDir)) {
          const files = await fs.promises.readdir(skuDir);
          // Sort files so main color image (no _N suffix) is always 1st, followed by _2, _3, ... numerically
          const parseImageSortKey = (fileName) => {
            const name = path.parse(fileName).name;
            const match = name.match(/^(.*)_(\d+)$/);
            if (match) {
              return { colorKey: match[1].toLowerCase(), num: parseInt(match[2], 10) };
            }
            return { colorKey: name.toLowerCase(), num: 1 };
          };
          files.sort((a, b) => {
            const ka = parseImageSortKey(a);
            const kb = parseImageSortKey(b);
            if (ka.colorKey !== kb.colorKey) {
              return ka.colorKey.localeCompare(kb.colorKey, undefined, { sensitivity: "base" });
            }
            return ka.num - kb.num;
          });

          for (const f of files) {
            const ext = path.extname(f).toLowerCase();
            if (!SUPPORTED_IMAGE_EXTENSIONS.includes(ext)) continue;
            const baseName = path.parse(f).name;

            let colorName = baseName;
            let angle = "1";
            const angleMatch = baseName.match(/^(.*)_(\d+)$/);
            if (angleMatch) {
              colorName = angleMatch[1];
              angle = angleMatch[2];
            }

            const matchedKey =
              Object.keys(galleryByColor).find(
                (k) => k.toLowerCase() === colorName.toLowerCase()
              ) || colorName;

            if (!galleryByColor[matchedKey]) {
              galleryByColor[matchedKey] = [];
            }

            const isAlreadyAdded = galleryByColor[matchedKey].some(
              (item) => item.fileName.toLowerCase() === f.toLowerCase()
            );

            if (!isAlreadyAdded) {
              let mtime = "";
              try {
                const stat = fs.statSync(path.join(skuDir, f));
                mtime = `&t=${Math.round(stat.mtimeMs)}`;
              } catch {}
              const fileObj = {
                fileName: f,
                color: matchedKey,
                angle,
                filePath: path.join(skuDir, f),
                url: `/api/v1/products/image?masterSku=${encodeURIComponent(cleanSku)}&color=${encodeURIComponent(matchedKey)}&filename=${encodeURIComponent(f)}${mtime}`,
              };
              galleryByColor[matchedKey].push(fileObj);

              if (
                !primaryByColor[matchedKey] ||
                baseName.toLowerCase() === matchedKey.toLowerCase()
              ) {
                primaryByColor[matchedKey] = fileObj;
              }
            }
          }
        }
      }
    } catch {
      // Ignore directory read errors
    }
  }

  return {
    ...primaryByColor,
    primaryByColor,
    galleryByColor,
  };
};
