import multer from "multer";

const storage = multer.memoryStorage();

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

/**
 * Inspect file buffer magic bytes to verify genuine JPG, PNG, or WebP content.
 */
export const hasValidImageMagicBytes = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return false;
  }

  // JPEG: FF D8 FF
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  // WebP: RIFF....WEBP
  const isWebp =
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50;

  return isJpeg || isPng || isWebp;
};

/**
 * Post-multer middleware that verifies actual file signature bytes (blocks SVG, .exe, 0-byte, and spoofed MIME types).
 */
export const validateImageMagicBytes = (req, res, next) => {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files?.image)) files.push(...req.files.image);
  if (Array.isArray(req.files?.file)) files.push(...req.files.file);
  if (Array.isArray(req.files?.images)) files.push(...req.files.images);

  for (const file of files) {
    const mime = (file.mimetype || "").toLowerCase();
    if (mime.includes("svg")) {
      return res.status(400).json({
        success: false,
        message: "SVG files are not allowed for security reasons.",
      });
    }
    if (!hasValidImageMagicBytes(file.buffer)) {
      return res.status(400).json({
        success: false,
        message: `Invalid image content in "${file.originalname || "file"}". Only valid JPG, PNG, and WebP images are allowed.`,
      });
    }
  }

  return next();
};

const uploadImage = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit for images
  },
  fileFilter(req, file, cb) {
    const mime = (file.mimetype || "").toLowerCase();
    if (!mime || mime.includes("svg") || !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
      return cb(new Error("Invalid file format. Only JPG, PNG, and WebP images are allowed."));
    }

    cb(null, true);
  },
});

export default uploadImage;
