import * as XLSX from "xlsx";

export function normalizeTemplateHeader(header) {
  return String(header ?? "")
    .trim()
    .replace(/\*$/, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

/**
 * Parse and strictly validate an uploaded Excel/CSV buffer against a Blank Template format.
 * Requires ALL template headers to be present, rejects unknown/unnamed/duplicate headers,
 * and validates every non-empty data row with `rowSchema`.
 */
export function parseAndValidateExcelTemplate(
  buffer,
  { blankHeaders, headerToField, rowSchema, profileLabel }
) {
  if (!buffer || buffer.length === 0) {
    throw createValidationError("The uploaded file is empty.");
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", raw: false });
  } catch {
    throw createValidationError(
      "Unable to read the uploaded file. Please upload a valid Excel or CSV file."
    );
  }

  const firstSheetName = workbook.SheetNames[0];
  const sheet = firstSheetName ? workbook.Sheets[firstSheetName] : null;
  if (!sheet || !sheet["!ref"]) {
    throw createValidationError(
      "The upload needs a header row and at least one data row matching the Blank Template."
    );
  }

  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: "" });
  if (rows.length < 2) {
    throw createValidationError(
      "The upload needs a header row and at least one data row matching the Blank Template."
    );
  }

  const headerRow = rows[0] || [];
  const usedCols = new Set();
  for (const row of rows) {
    row.forEach((cell, idx) => {
      if (String(cell ?? "").trim() !== "") {
        usedCols.add(idx);
      }
    });
  }

  const colIndexToField = new Map();
  const seenHeaders = new Set();
  const invalidHeaders = [];

  for (const idx of [...usedCols].sort((a, b) => a - b)) {
    const rawLabel = String(headerRow[idx] ?? "").trim();
    const normalized = normalizeTemplateHeader(rawLabel);

    if (!normalized) {
      invalidHeaders.push(`unnamed column ${idx + 1}`);
    } else if (!headerToField[normalized]) {
      invalidHeaders.push(rawLabel);
    } else if (seenHeaders.has(normalized)) {
      invalidHeaders.push(`${rawLabel} (duplicate)`);
    } else {
      seenHeaders.add(normalized);
      colIndexToField.set(idx, headerToField[normalized]);
    }
  }

  if (invalidHeaders.length > 0) {
    throw createValidationError(
      `Invalid columns for ${profileLabel} upload: ${invalidHeaders.join(", ")}. Please use the Blank Template format.`
    );
  }

  const missingHeaders = blankHeaders.filter(
    (h) => !seenHeaders.has(normalizeTemplateHeader(h))
  );
  if (missingHeaders.length > 0) {
    throw createValidationError(
      `Missing column(s): ${missingHeaders.join(", ")}. Please use the exact Blank Template format.`
    );
  }

  const allFields = Object.values(headerToField);
  const parsedRows = [];
  const rowErrors = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const hasData = [...colIndexToField.keys()].some(
      (idx) => String(row[idx] ?? "").trim() !== ""
    );
    if (!hasData) continue;

    const rawObj = {};
    for (const field of allFields) {
      rawObj[field] = "";
    }
    for (const [idx, field] of colIndexToField.entries()) {
      rawObj[field] = String(row[idx] ?? "").trim();
    }

    const result = rowSchema.safeParse(rawObj);
    if (!result.success) {
      const msg = result.error.issues.map((issue) => issue.message).join("; ");
      rowErrors.push(`Row ${i + 1}: ${msg}`);
    } else {
      parsedRows.push(result.data);
    }
  }

  if (parsedRows.length === 0 && rowErrors.length === 0) {
    throw createValidationError(`No data rows found in the uploaded ${profileLabel} file.`);
  }

  if (rowErrors.length > 0) {
    const preview = rowErrors.slice(0, 5).join(" | ");
    const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
    throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
  }

  return parsedRows;
}
