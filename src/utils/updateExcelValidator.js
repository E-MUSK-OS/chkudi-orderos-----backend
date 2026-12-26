import * as XLSX from "xlsx";
import { normalizeTemplateHeader, createValidationError } from "./excelTemplateValidator.js";
import {
  isValidProductAnalyticsUrl,
  normalizePurchaseChallanDate,
  normalizeSalesChallanDate,
} from "./profileExcelImports.js";
import {
  gstRegex,
  panRegex,
  ifscRegex,
  pincodeRegex,
  phoneRegex,
  accountNumberRegex,
  emailRegex,
} from "../validations/company.validation.js";

const ID_COLUMN_HEADERS = {
  product: "SKU*",
  material: "Material SKU*",
  company: "Company Code*",
  ledger: "Ledger Name*",
  employee: "Employee ID*",
  salaried: "Employee ID*",
  productAnalytics: "Seller SKU*",
  purchaseChallan: "Challan No*",
  salesChallan: "Particulars [SKU]*",
};

const FIXED_FIELDS_MAP = {
  "product-analytics-details": ["Seller SKU"],
  "purchase-challan-details": ["Challan No", "Particulars [SKU]"],
  "sales-challan-details": ["Particulars [SKU]"],
};

const RACK_ADDRESS_SECTIONS = new Set(["product-rack-address", "material-rack-address"]);

export function validateUpdateExcelHeaders(buffer, { profile, sectionId, selectedFields }) {
  if (!buffer || buffer.length === 0) {
    throw createValidationError("The uploaded file is empty.");
  }

  const baseIdHeader = ID_COLUMN_HEADERS[profile];
  if (!baseIdHeader) {
    throw createValidationError("Unknown upload profile.");
  }
  const idHeader = sectionId === "product-sku-details" ? "Master SKU" : baseIdHeader;

  const isRackAddress = RACK_ADDRESS_SECTIONS.has(sectionId);
  const fieldsList = Array.isArray(selectedFields) ? selectedFields : [];
  if (!isRackAddress && fieldsList.length === 0) {
    throw createValidationError("Please select at least one field before uploading for this section.");
  }

  const fixedFields = FIXED_FIELDS_MAP[sectionId] || [];
  const expectedList = isRackAddress
    ? [idHeader, "Master SKU", "Rack Address"]
    : [idHeader, ...fieldsList, ...fixedFields];

  const allowed = new Set(expectedList.map(normalizeTemplateHeader));
  if (sectionId === "product-rack-address" || sectionId === "material-rack-address") {
    allowed.add(normalizeTemplateHeader("Variant SKU"));
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", raw: true });
  } catch {
    throw createValidationError("Unable to read the uploaded file. Please upload a valid Excel or CSV file.");
  }

  const names = profile === "product" ? workbook.SheetNames : workbook.SheetNames.slice(0, 1);
  for (const name of names) {
    const sheet = workbook.Sheets[name];
    if (!sheet || !sheet["!ref"]) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    if (rows.length < 2) continue;

    const hasDataRow = rows.slice(1).some((row) =>
      row.some((cell) => String(cell ?? "").trim() !== "")
    );
    if (!hasDataRow) continue;

    const headers = rows[0];
    const used = new Set();
    for (const row of rows) {
      row.forEach((cell, index) => {
        if (String(cell ?? "").trim() !== "") used.add(index);
      });
    }

    const seen = new Set();
    const invalid = [];
    for (const index of [...used].sort((a, b) => a - b)) {
      const label = String(headers[index] ?? "").trim();
      const key = normalizeTemplateHeader(label);
      if (!key) invalid.push(`unnamed column ${index + 1}`);
      else if (!allowed.has(key)) invalid.push(label);
      else if (seen.has(key)) invalid.push(`${label} (duplicate)`);
      seen.add(key);
    }

    if (invalid.length > 0) {
      throw createValidationError(
        `Uploaded headers do not match the selected fields. Unexpected column(s): ${invalid.join(", ")}.`
      );
    }

    const missing = expectedList.filter((h) => !seen.has(normalizeTemplateHeader(h)));
    if (missing.length > 0) {
      throw createValidationError(
        `Uploaded headers do not match the selected fields. Missing column(s): ${missing.join(", ")}.`
      );
    }

    if (profile === "company") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        const gst = getVal(row, "gstin").toUpperCase();
        if (gst && !gstRegex.test(gst)) issues.push("GSTIN must be a valid 15-character GSTIN");
        const pan = getVal(row, "pan number").toUpperCase();
        if (pan && !panRegex.test(pan)) issues.push("PAN Number must be a valid 10-character PAN");
        const email = getVal(row, "email");
        if (email && !emailRegex.test(email)) issues.push("Email must be a valid email address");
        const phone = getVal(row, "phone");
        if (phone && !phoneRegex.test(phone)) issues.push("Phone must be 10 to 15 digits");
        const pin = getVal(row, "pincode");
        if (pin && !pincodeRegex.test(pin)) issues.push("Pincode must be a valid 6-digit Indian pincode");
        const acc = getVal(row, "account number");
        if (acc && !accountNumberRegex.test(acc)) issues.push("Account Number must be 6 to 20 digits");
        const ifsc = getVal(row, "ifsc code").toUpperCase();
        if (ifsc && !ifscRegex.test(ifsc)) issues.push("IFSC Code must be a valid 11-character IFSC");
        const status = getVal(row, "status").toUpperCase();
        if (status && !["ACTIVE", "DRAFT", "INACTIVE"].includes(status)) {
          issues.push("Status must be ACTIVE, DRAFT, or INACTIVE");
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "ledger") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        if (!getVal(row, "ledger name")) issues.push("Ledger Name is required");
        const ob = getVal(row, "opening balance");
        if (ob && Number.isNaN(Number(ob))) issues.push("Opening Balance must be a valid number");
        const cd = getVal(row, "credit/debit").toLowerCase();
        if (cd && !["credit", "debit", "cr", "dr"].includes(cd)) issues.push("Credit/Debit must be Credit or Debit");
        const cdl = getVal(row, "credit debit limit");
        if (cdl && Number.isNaN(Number(cdl))) issues.push("Credit Debit Limit must be a valid number");
        const bdd = getVal(row, "bill due days");
        if (bdd && (Number.isNaN(Number(bdd)) || Number(bdd) < 0)) issues.push("Bill Due Days must be a non-negative number");
        const email = getVal(row, "email");
        if (email && !emailRegex.test(email)) issues.push("Email must be a valid email address");
        const gst = getVal(row, "gst no").toUpperCase();
        if (gst && !gstRegex.test(gst)) issues.push("GST No must be a valid 15-character GSTIN");
        const pan = getVal(row, "pan number").toUpperCase();
        if (pan && !panRegex.test(pan)) issues.push("PAN Number must be a valid 10-character PAN");
        const acc = getVal(row, "account no");
        if (acc && !accountNumberRegex.test(acc)) issues.push("Account No must be 6 to 20 digits");
        const ifsc = getVal(row, "ifsc code").toUpperCase();
        if (ifsc && !ifscRegex.test(ifsc)) issues.push("IFSC Code must be a valid 11-character IFSC");
        const bp = getVal(row, "billing pincode");
        if (bp && !pincodeRegex.test(bp)) issues.push("Billing Pincode must be a valid 6-digit Indian pincode");
        const sp = getVal(row, "shipping pincode");
        if (sp && !pincodeRegex.test(sp)) issues.push("Shipping Pincode must be a valid 6-digit Indian pincode");
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "employee") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const isValidEmployeeDate = (val) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          const [y, m, d] = val.split("-").map(Number);
          const dt = new Date(Date.UTC(y, m - 1, d));
          return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
        }
        if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(val)) {
          const [d, m, y] = val.split(/[-/]/).map(Number);
          const dt = new Date(Date.UTC(y, m - 1, d));
          return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
        }
        if (/^\d{4,5}(\.\d+)?$/.test(val)) {
          const n = Number(val);
          return n >= 1 && n <= 80000;
        }
        return !Number.isNaN(Date.parse(val));
      };
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        if (!getVal(row, "employee id")) issues.push("Employee ID is required");
        if (colByKey.has("full name") && !getVal(row, "full name")) issues.push("Full Name is required");
        if (colByKey.has("department") && !getVal(row, "department")) issues.push("Department is required");
        if (colByKey.has("designation") && !getVal(row, "designation")) issues.push("Designation is required");
        const dob = getVal(row, "date of birth");
        if (dob && !isValidEmployeeDate(dob)) issues.push("Date of Birth must be a valid date (YYYY-MM-DD or DD-MM-YYYY)");
        const status = getVal(row, "active status").toUpperCase();
        if (status && !["ACTIVE", "INACTIVE", "TRUE", "FALSE", "YES", "NO", "1", "0"].includes(status)) {
          issues.push("Active Status must be ACTIVE or INACTIVE");
        }
        const mobile = getVal(row, "mobile no");
        if (colByKey.has("mobile no") && (!mobile || !phoneRegex.test(mobile))) {
          issues.push("Mobile No must be 10 to 15 digits");
        }
        const email = getVal(row, "personal email") || getVal(row, "email");
        if (email && !emailRegex.test(email)) issues.push("Personal Email must be a valid email address");
        const aadhar = getVal(row, "aadhar no");
        if (aadhar && !/^[0-9]{12}$/.test(aadhar)) issues.push("Aadhar No must be a valid 12-digit number");
        const pan = getVal(row, "pan no").toUpperCase();
        if (pan && !panRegex.test(pan)) issues.push("PAN No must be a valid 10-character PAN");
        const acc = getVal(row, "account number");
        if (acc && !accountNumberRegex.test(acc)) issues.push("Account Number must be 6 to 20 digits");
        const ifsc = getVal(row, "ifsc code").toUpperCase();
        if (ifsc && !ifscRegex.test(ifsc)) issues.push("IFSC Code must be a valid 11-character IFSC");
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "salaried") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const nonNegFields = [
        { key: "basic salary", label: "Basic Salary" },
        { key: "hra", label: "HRA" },
        { key: "conveyance allowance", label: "Conveyance Allowance" },
        { key: "special allowance", label: "Special Allowance" },
        { key: "medical allowance", label: "Medical Allowance" },
        { key: "pf deduction", label: "PF Deduction" },
        { key: "esi deduction", label: "ESI Deduction" },
        { key: "professional tax", label: "Professional Tax" },
        { key: "tds", label: "TDS" },
        { key: "absent hours", label: "Absent Hours" },
        { key: "overtime hours", label: "Overtime Hours" },
        { key: "paid leave days", label: "Paid Leave Days" },
        { key: "unpaid leave days", label: "Unpaid Leave Days" },
      ];
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        if (!getVal(row, "employee id")) issues.push("Employee ID is required");
        for (const f of nonNegFields) {
          const val = getVal(row, f.key);
          if (val !== "") {
            const num = Number(val);
            if (!Number.isFinite(num) || num < 0) {
              issues.push(`${f.label} must be a non-negative number`);
            }
          }
        }
        const wd = getVal(row, "working days");
        if (wd !== "") {
          const n = Number(wd);
          if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 366) {
            issues.push("Working Days must be a whole number between 1 and 366");
          }
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "material") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const nonNegFloatFields = [
        { key: "gst %", label: "GST %" },
        { key: "material points", label: "Material Points" },
        { key: "material cost", label: "Material Cost" },
        { key: "sales rate", label: "Sales Rate" },
        { key: "dealer rate", label: "Dealer Rate" },
        { key: "retail rate", label: "Retail Rate" },
        { key: "mrp", label: "MRP" },
        { key: "less %", label: "Less %" },
        { key: "opening rate", label: "Opening Rate" },
        { key: "width", label: "Width" },
        { key: "gsm", label: "GSM" },
      ];
      const nonNegIntFields = [
        { key: "minimum stock", label: "Minimum Stock" },
        { key: "re-order level stock", label: "Re-Order Level Stock" },
        { key: "opening stock", label: "Opening Stock" },
      ];
      const boolVals = new Set(["yes", "no", "true", "false", "1", "0", "y", "n", "active", "inactive"]);
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        if (!getVal(row, "material sku")) issues.push("Material SKU is required");
        if (colByKey.has("master sku") && !getVal(row, "master sku")) issues.push("Master SKU is required");
        if (colByKey.has("material name") && !getVal(row, "material name")) issues.push("Material Name is required");
        if (colByKey.has("category") && !getVal(row, "category")) issues.push("Category is required");
        for (const f of nonNegFloatFields) {
          const val = getVal(row, f.key);
          if (val !== "") {
            const num = Number(val);
            if (!Number.isFinite(num) || num < 0) issues.push(`${f.label} must be a non-negative number`);
          }
        }
        for (const f of nonNegIntFields) {
          const val = getVal(row, f.key);
          if (val !== "") {
            const num = Number(val);
            if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
              issues.push(`${f.label} must be a non-negative whole number`);
            }
          }
        }
        for (const bf of [
          { key: "active", label: "Active" },
          { key: "is paired", label: "Is Paired" },
        ]) {
          const val = getVal(row, bf.key).toLowerCase();
          if (val && !boolVals.has(val)) issues.push(`${bf.label} must be Yes or No`);
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "product") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const nonNegFloatFields = [
        { key: "gst %", label: "GST %" },
        { key: "cost", label: "Cost" },
        { key: "dealer rate", label: "Dealer Rate" },
        { key: "retail rate", label: "Retail Rate" },
        { key: "mrp", label: "MRP" },
        { key: "product points", label: "Product Points" },
      ];
      const nonNegIntFields = [
        { key: "opening stock", label: "Opening Stock" },
        { key: "minimum stock", label: "Minimum Stock" },
        { key: "re-order level stock", label: "Re-Order Level Stock" },
      ];
      const boolVals = new Set(["yes", "no", "true", "false", "1", "0", "y", "n", "active", "inactive"]);
      const rowErrors = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        const idNorm = normalizeTemplateHeader(idHeader);
        if (!getVal(row, idNorm)) {
          issues.push(`${idHeader.replace(/\*$/, "")} is required`);
        }
        if (colByKey.has("variant sku") && !getVal(row, "variant sku")) {
          issues.push("Variant SKU is required");
        }
        if (colByKey.has("master sku") && !getVal(row, "master sku")) {
          issues.push("Master SKU is required");
        }
        if (colByKey.has("name") && !getVal(row, "name")) {
          issues.push("Name is required");
        }
        if (colByKey.has("category") && !getVal(row, "category")) {
          issues.push("Category is required");
        }
        for (const f of nonNegFloatFields) {
          const val = getVal(row, f.key);
          if (val !== "") {
            const num = Number(val);
            if (!Number.isFinite(num) || num < 0) issues.push(`${f.label} must be a non-negative number`);
          }
        }
        for (const f of nonNegIntFields) {
          const val = getVal(row, f.key);
          if (val !== "") {
            const num = Number(val);
            if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
              issues.push(`${f.label} must be a non-negative whole number`);
            }
          }
        }
        for (const bf of [
          { key: "active", label: "Active" },
          { key: "is paired", label: "Is Paired" },
        ]) {
          const val = getVal(row, bf.key).toLowerCase();
          if (val && !boolVals.has(val)) issues.push(`${bf.label} must be Yes or No`);
        }
        const barcodeVal = getVal(row, "generate barcode").toLowerCase();
        if (barcodeVal && !["yes", "no"].includes(barcodeVal)) {
          issues.push("Generate Barcode must be Yes or No");
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "productAnalytics") {
      const VALID_DAYS = new Set([
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
      ]);
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const rowErrors = [];
      const idNorm = normalizeTemplateHeader(idHeader);
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        const sku = getVal(row, idNorm);
        if (!sku) {
          issues.push("Seller SKU is required");
        } else if (sku.length > 255) {
          issues.push("Seller SKU must be at most 255 characters");
        }
        const operatorName = getVal(row, "operator name");
        if (operatorName.length > 255) {
          issues.push("Operator Name must be at most 255 characters");
        }
        const day = getVal(row, "day").toLowerCase();
        if (day && !VALID_DAYS.has(day)) {
          issues.push("Day must be Sunday through Saturday");
        }
        const url = getVal(row, "product url");
        if (url && !isValidProductAnalyticsUrl(url)) {
          issues.push("Product URL must be a valid http/https URL");
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "salesChallan") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const rowErrors = [];
      const idNorm = normalizeTemplateHeader(idHeader);
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        const sku = getVal(row, idNorm);
        if (!sku) {
          issues.push("Particulars [SKU] is required");
        } else if (sku.length > 255) {
          issues.push("Particulars [SKU] must be at most 255 characters");
        }
        const name = getVal(row, "particulars [name]");
        if (name.length > 255) {
          issues.push("Particulars [Name] must be at most 255 characters");
        }
        const qty = getVal(row, "quantity");
        if (qty !== "") {
          const num = Number(qty);
          if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
            issues.push("Quantity must be a positive whole number");
          }
        }
        const rate = getVal(row, "rate");
        if (rate !== "") {
          const num = Number(rate);
          if (!Number.isFinite(num) || num < 0) {
            issues.push("Rate must be a non-negative number");
          }
        }
        const disDate = getVal(row, "dis.date");
        if (disDate !== "" && normalizeSalesChallanDate(disDate) === null) {
          issues.push("Dis.Date must be a valid date (YYYY-MM-DD or DD-MM-YYYY)");
        }
        const subCn = getVal(row, "sub c.n");
        if (subCn.length > 100) {
          issues.push("Sub C.N must be at most 100 characters");
        }
        const remarks = getVal(row, "remarks");
        if (remarks.length > 500) {
          issues.push("Remarks must be at most 500 characters");
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (profile === "purchaseChallan") {
      const colByKey = new Map();
      for (const index of used) {
        const key = normalizeTemplateHeader(headers[index]);
        if (key) colByKey.set(key, index);
      }
      const getVal = (row, k) => {
        const idx = colByKey.get(k);
        return idx === undefined ? "" : String(row[idx] ?? "").trim();
      };
      const rowErrors = [];
      const idNorm = normalizeTemplateHeader(idHeader);
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const hasVal = [...colByKey.values()].some((idx) => String(row[idx] ?? "").trim() !== "");
        if (!hasVal) continue;
        const issues = [];
        const challanNo = getVal(row, idNorm);
        if (!challanNo) {
          issues.push("Challan No is required");
        } else if (challanNo.length > 100) {
          issues.push("Challan No must be at most 100 characters");
        }
        const sku = getVal(row, "particulars [sku]");
        if (!sku) {
          issues.push("Particulars [SKU] is required");
        } else if (sku.length > 255) {
          issues.push("Particulars [SKU] must be at most 255 characters");
        }
        if (getVal(row, "particulars [name]").length > 255) {
          issues.push("Particulars [Name] must be at most 255 characters");
        }
        const ordQty = getVal(row, "ord.qty");
        if (ordQty !== "") {
          const num = Number(ordQty);
          if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
            issues.push("Ord.Qty must be a non-negative whole number");
          }
        }
        const recQty = getVal(row, "rec.qty");
        if (recQty !== "") {
          const num = Number(recQty);
          if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
            issues.push("Rec.Qty must be a non-negative whole number");
          }
        }
        const rate = getVal(row, "rate");
        if (rate !== "") {
          const num = Number(rate);
          if (!Number.isFinite(num) || num < 0) {
            issues.push("Rate must be a non-negative number");
          }
        }
        if (getVal(row, "po no").length > 100) {
          issues.push("PO No must be at most 100 characters");
        }
        const recDate = getVal(row, "rec.date");
        if (recDate !== "" && normalizePurchaseChallanDate(recDate) === null) {
          issues.push("Rec.Date must be a valid date (YYYY-MM-DD or DD-MM-YYYY)");
        }
        if (getVal(row, "remarks").length > 500) {
          issues.push("Remarks must be at most 500 characters");
        }
        if (issues.length > 0) rowErrors.push(`Row ${i + 1}: ${issues.join("; ")}`);
      }
      if (rowErrors.length > 0) {
        const preview = rowErrors.slice(0, 5).join(" | ");
        const suffix = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more error(s))` : "";
        throw createValidationError(`Invalid data in uploaded file: ${preview}${suffix}`);
      }
    }

    if (seen.size > 0) return true;
  }

  throw createValidationError("The upload needs a header row and at least one data row.");
}
