import * as xlsx from "xlsx";
import {
  bulkUpsertFlipkartImports,
  getFlipkartImports,
  deleteFlipkartImportById,
  updateFlipkartImportById,
  deleteAllFlipkartImportsByUser,
  upsertFlipkartImport,
} from "../repositories/flipkartImport.repository.js";

/**
 * Import Flipkart FSN list from Excel file
 */
export const importFlipkartFromExcelService = async (userId, fileBuffer) => {
  if (!fileBuffer) {
    throw new Error("No file uploaded.");
  }

  // Use xlsx to safely read the file buffer, avoiding exceljs table parsing crashes
  const workbook = xlsx.read(fileBuffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  if (!worksheet) {
    throw new Error("Excel sheet is empty.");
  }

  // Parse to array of arrays
  const rows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
  if (rows.length < 2) {
    throw new Error("No valid Flipkart data found in Excel file.");
  }

  const headerRow = rows[0];
  const headerMap = {};

  headerRow.forEach((cellVal, colIndex) => {
    const rawText = String(cellVal || "").trim();
    const headerText = rawText.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (headerText) {
      headerMap[headerText] = colIndex;
    }
  });

  const hasFsn =
    headerMap["fsn"] !== undefined ||
    headerMap["fsncode"] !== undefined ||
    headerMap["flipkartfsn"] !== undefined ||
    headerMap["flipkartfsn"] !== undefined;
  const hasSku =
    headerMap["sku"] !== undefined ||
    headerMap["mastersku"] !== undefined ||
    headerMap["productsku"] !== undefined ||
    headerMap["sellersku"] !== undefined;
  const isProductSheet = headerMap["productname"] !== undefined;
  const isMyntraSheet =
    headerMap["myntrasku"] !== undefined ||
    headerMap["myntraskucode"] !== undefined;
  const isDedicatedAsinSheet =
    headerMap["asin"] !== undefined && !hasFsn;

  if (!hasFsn || !hasSku || isProductSheet || isMyntraSheet || isDedicatedAsinSheet) {
    throw new Error(
      "Please upload the appropriate sheet format for Flipkart Import! You can download the demo sheet for reference."
    );
  }

  const getColValue = (row, fieldKeys) => {
    for (const key of fieldKeys) {
      const colNum = headerMap[key];
      if (colNum !== undefined) {
        const extracted = String(row[colNum] || "").trim();
        if (extracted) {
          return extracted;
        }
      }
    }
    return "";
  };

  const itemsToCreate = [];

  for (let rowNum = 1; rowNum < rows.length; rowNum++) {
    const row = rows[rowNum];

    let fsn = getColValue(row, ["fsn", "fsncode", "flipkartfsn", "flipkartfsn"]);
    let sku = getColValue(row, ["sku", "mastersku", "productsku", "sellersku", "fullsku"]);
    let rackAddress = getColValue(row, [
      "rackaddress",
      "rack",
      "racklocation",
      "address",
      "location",
    ]);

    // Positional fallback if headers did not match named keys
    if (!fsn && !sku) {
      const col1 = String(row[0] || "").trim();
      const col2 = String(row[1] || "").trim();
      const col3 = String(row[2] || "").trim();

      if (col1 || col2) {
        fsn = col1;
        sku = col2 || col1;
        rackAddress = col3 || null;
      }
    }

    if (!fsn && !sku) {
      continue;
    }

    itemsToCreate.push({
      fsn: fsn || "",
      sku: sku || "",
      rackAddress: rackAddress || null,
      userId,
    });
  }

  if (itemsToCreate.length === 0) {
    throw new Error("No valid Flipkart data found in Excel file.");
  }

  const result = await bulkUpsertFlipkartImports(itemsToCreate, userId);

  return {
    count: result.count,
    itemsCreated: itemsToCreate.length,
  };
};

/**
 * Get Flipkart imports for user
 */
export const getFlipkartImportsService = async (userId, { search } = {}) => {
  return getFlipkartImports({ userId, search });
};

/**
 * Delete Flipkart import by ID
 */
export const deleteFlipkartImportService = async (id, userId) => {
  return deleteFlipkartImportById(id, userId);
};

/**
 * Update Flipkart import by ID
 */
export const updateFlipkartImportService = async (id, userId, data) => {
  return updateFlipkartImportById(id, userId, data);
};

/**
 * Clear all Flipkart imports
 */
export const clearFlipkartImportsService = async (userId) => {
  return deleteAllFlipkartImportsByUser(userId);
};

/**
 * Create single Flipkart import record
 */
export const createFlipkartImportService = async (userId, data) => {
  if (!data.fsn || !data.fsn.trim()) {
    throw new Error("FSN Code is required.");
  }
  return await upsertFlipkartImport({
    userId,
    fsn: data.fsn.trim(),
    sku: data.sku ? data.sku.trim() : "",
    rackAddress: data.rackAddress ? data.rackAddress.trim() : null,
  });
};
