import multer from "multer";

const storage = multer.memoryStorage();

const excelUpload = multer({
  storage,

  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },

  fileFilter(req, file, cb) {
    const allowedMimeTypes = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "application/vnd.ms-excel.sheet.macroEnabled.12",
      "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
      "application/vnd.oasis.opendocument.spreadsheet",
      "text/csv",
      "application/csv",
    ];
    const allowedExts = [".xlsx", ".xls", ".csv", ".xlsm", ".xlsb", ".ods"];
    const lowerName = (file.originalname || "").toLowerCase();
    const hasAllowedExt = allowedExts.some((ext) => lowerName.endsWith(ext));

    if (!allowedMimeTypes.includes(file.mimetype) && !hasAllowedExt) {
      return cb(
        new Error("Only Excel (.xlsx, .xls, .xlsm, .xlsb, .ods) and CSV (.csv) files are allowed.")
      );
    }

    cb(null, true);
  },
});

export default excelUpload; 