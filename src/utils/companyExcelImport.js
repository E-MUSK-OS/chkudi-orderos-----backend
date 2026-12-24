import * as XLSX from "xlsx";
import { companyExcelRowSchema } from "../validations/company.validation.js";

export const COMPANY_BLANK_TEMPLATE_HEADERS = [
  "Company Code*",
  "Company Name*",
  "Owner Name*",
  "GST Number*",
  "PAN Number",
  "Email",
  "Phone",
  "Address Line 1",
  "City",
  "State",
  "Pincode",
  "Bank Name",
  "Account Number",
  "IFSC Code",
];

const HEADER_TO_FIELD = {
  "company code": "companyCode",
  "company name": "companyName",
  "owner name": "ownerName",
  "gst number": "gstNumber",
  "pan number": "panNumber",
  email: "email",
  phone: "phone",
  "address line 1": "addressLine1",
  city: "city",
  state: "state",
  pincode: "pincode",
  "bank name": "bankName",
  "account number": "accountNumber",
  "ifsc code": "ifscCode",
};

const ALL_REQUIRED_HEADERS = COMPANY_BLANK_TEMPLATE_HEADERS.map(normalizeCompanyHeader);

export function normalizeCompanyHeader(header) {
  return String(header ?? "")
    .trim()
    .replace(/\*$/, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

/**
 * Parse and strictly validate an uploaded Company Profile Excel/CSV buffer
 * against the Blank Template format.
 */
export function parseAndValidateCompanyExcel(buffer) {
  if (!buffer || buffer.length === 0) {
    throw createValidationError("The uploaded file is empty.");
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", raw: false });
  } catch {
    throw createValidationError("Unable to read the uploaded file. Please upload a valid Excel or CSV file.");
  }

  const firstSheetName = workbook.SheetNames[0];
  const sheet = firstSheetName ? workbook.Sheets[firstSheetName] : null;
  if (!sheet || !sheet["!ref"]) {
    throw createValidationError("The upload needs a header row and at least one data row matching the Blank Template.");
  }

  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: "" });
  if (rows.length < 2) {
    throw createValidationError("The upload needs a header row and at least one data row matching the Blank Template.");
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
    const normalized = normalizeCompanyHeader(rawLabel);

    if (!normalized) {
      invalidHeaders.push(`unnamed column ${idx + 1}`);
    } else if (!HEADER_TO_FIELD[normalized]) {
      invalidHeaders.push(rawLabel);
    } else if (seenHeaders.has(normalized)) {
      invalidHeaders.push(`${rawLabel} (duplicate)`);
    } else {
      seenHeaders.add(normalized);
      colIndexToField.set(idx, HEADER_TO_FIELD[normalized]);
    }
  }

  if (invalidHeaders.length > 0) {
    throw createValidationError(
      `Invalid columns for Company Profile upload: ${invalidHeaders.join(", ")}. Please use the Blank Template format.`
    );
  }

  const missingHeaders = ALL_REQUIRED_HEADERS.filter((req) => !seenHeaders.has(req));
  if (missingHeaders.length > 0) {
    const missingLabels = missingHeaders.map(
      (req) => COMPANY_BLANK_TEMPLATE_HEADERS.find((h) => normalizeCompanyHeader(h) === req) || req
    );
    throw createValidationError(
      `Missing column(s): ${missingLabels.join(", ")}. Please use the exact Blank Template format.`
    );
  }

  const parsedRows = [];
  const rowErrors = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const hasData = [...colIndexToField.keys()].some((idx) => String(row[idx] ?? "").trim() !== "");
    if (!hasData) continue;

    const rawObj = {
      companyCode: "",
      companyName: "",
      ownerName: "",
      gstNumber: "",
      panNumber: "",
      email: "",
      phone: "",
      addressLine1: "",
      city: "",
      state: "",
      pincode: "",
      bankName: "",
      accountNumber: "",
      ifscCode: "",
    };

    for (const [idx, field] of colIndexToField.entries()) {
      rawObj[field] = String(row[idx] ?? "").trim();
    }

    const result = companyExcelRowSchema.safeParse(rawObj);
    if (!result.success) {
      const msg = result.error.issues.map((issue) => issue.message).join("; ");
      rowErrors.push(`Row ${i + 1}: ${msg}`);
    } else {
      parsedRows.push(result.data);
    }
  }

  if (parsedRows.length === 0 && rowErrors.length === 0) {
    throw createValidationError("No data rows found in the uploaded company file.");
  }

  if (rowErrors.length > 0) {
    const preview = rowErrors.slice(0, 5).join(" | ");
    const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
    throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
  }

  return parsedRows;
}
