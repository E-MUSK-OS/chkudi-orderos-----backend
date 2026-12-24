import { z } from "zod";
import { parseAndValidateExcelTemplate } from "./excelTemplateValidator.js";

const optStr = (max = 255) =>
  z
    .string()
    .trim()
    .max(max, `Value must be at most ${max} characters`)
    .transform((v) => (v ? v : undefined));

const optNonNegNum = (label) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => (v ? Number(v) : undefined));

const reqNonNegNum = (label) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => Number(v));

/* ==========================================================================
   1. Product Profile Blank Template (32 columns)
   ========================================================================== */
export const PRODUCT_BLANK_TEMPLATE_HEADERS = [
  "SKU*",
  "Variant SKU*",
  "Master SKU*",
  "Product Name*",
  "Marketplace",
  "Category*",
  "Sub Category",
  "Brand Name",
  "Reference Party",
  "Unit",
  "Color",
  "Size",
  "Gender",
  "HSN Code",
  "GST %",
  "Description",
  "Cost",
  "Dealer Rate",
  "Retail Rate",
  "MRP*",
  "Warehouse",
  "Opening Stock",
  "Minimum Stock",
  "Re-Order Level Stock",
  "Product Points",
  "Is Paired",
  "Availability",
  "Rack Address",
  "ASIN",
  "FSN Code",
  "Myntra SKU",
  "Active",
];

const PRODUCT_HEADER_TO_FIELD = Object.fromEntries(
  PRODUCT_BLANK_TEMPLATE_HEADERS.map((h) => [
    h.replace(/\*$/, "").trim().toLowerCase(),
    h.replace(/\*$/, "").trim().toLowerCase().replace(/[^a-z0-9]/g, "_"),
  ])
);

const prodOptNonNegNum = (label) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => (v ? Number(v) : undefined));

const prodReqNonNegNum = (label) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => Number.isFinite(Number(v)) && Number(v) >= 0, {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => Number(v));

const prodOptNonNegInt = (label) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (Number.isFinite(Number(v)) && Number.isInteger(Number(v)) && Number(v) >= 0), {
      message: `${label} must be a non-negative whole number`,
    })
    .transform((v) => (v ? Number(v) : undefined));

const productExcelRowSchema = z.object({
  sku: z.string().trim().min(1, "SKU is required").max(100),
  variant_sku: z.string().trim().min(1, "Variant SKU is required").max(100),
  master_sku: z.string().trim().min(1, "Master SKU is required").max(100),
  product_name: z.string().trim().min(1, "Product Name is required").max(255),
  marketplace: optStr(),
  category: z.string().trim().min(1, "Category is required").max(100),
  sub_category: optStr(100),
  brand_name: optStr(100),
  reference_party: optStr(100),
  unit: optStr(50),
  color: optStr(),
  size: optStr(),
  gender: optStr(50),
  hsn_code: optStr(50),
  gst__: prodOptNonNegNum("GST %"),
  description: optStr(1000),
  cost: prodOptNonNegNum("Cost"),
  dealer_rate: prodOptNonNegNum("Dealer Rate"),
  retail_rate: prodOptNonNegNum("Retail Rate"),
  mrp: prodReqNonNegNum("MRP"),
  warehouse: optStr(),
  opening_stock: prodOptNonNegInt("Opening Stock"),
  minimum_stock: prodOptNonNegInt("Minimum Stock"),
  re_order_level_stock: prodOptNonNegInt("Re-Order Level Stock"),
  product_points: prodOptNonNegNum("Product Points"),
  is_paired: optStr(50),
  availability: optStr(50),
  rack_address: optStr(100),
  asin: optStr(100),
  fsn_code: optStr(100),
  myntra_sku: optStr(100),
  active: optStr(50),
});

export function validateProductBlankTemplateExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: PRODUCT_BLANK_TEMPLATE_HEADERS,
    headerToField: PRODUCT_HEADER_TO_FIELD,
    rowSchema: productExcelRowSchema,
    profileLabel: "Product Profile",
  });
}

/* ==========================================================================
   2. Material Profile Blank Template (16 columns)
   ========================================================================== */
export const MATERIAL_BLANK_TEMPLATE_HEADERS = [
  "Material SKU*",
  "Master SKU*",
  "Material Name*",
  "Category*",
  "Sub Category",
  "Brand",
  "Unit",
  "Width",
  "GSM",
  "HSN Code",
  "GST %",
  "Material Cost",
  "Sales Rate",
  "Opening Stock",
  "Opening Rate",
  "Rack Address",
];

const MATERIAL_HEADER_TO_FIELD = Object.fromEntries(
  MATERIAL_BLANK_TEMPLATE_HEADERS.map((h) => [
    h.replace(/\*$/, "").trim().toLowerCase(),
    h.replace(/\*$/, "").trim().toLowerCase().replace(/[^a-z0-9]/g, "_"),
  ])
);

const matOptNonNegNum = (label) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => (v ? Number(v) : undefined));

const matOptNonNegInt = (label) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (Number.isFinite(Number(v)) && Number.isInteger(Number(v)) && Number(v) >= 0), {
      message: `${label} must be a non-negative whole number`,
    })
    .transform((v) => (v ? Number(v) : undefined));

const materialExcelRowSchema = z.object({
  material_sku: z.string().trim().min(1, "Material SKU is required").max(100),
  master_sku: z.string().trim().min(1, "Master SKU is required").max(100),
  material_name: z.string().trim().min(1, "Material Name is required").max(255),
  category: z.string().trim().min(1, "Category is required").max(100),
  sub_category: optStr(100),
  brand: optStr(100),
  unit: optStr(50),
  width: matOptNonNegNum("Width"),
  gsm: matOptNonNegNum("GSM"),
  hsn_code: optStr(50),
  gst__: matOptNonNegNum("GST %"),
  material_cost: matOptNonNegNum("Material Cost"),
  sales_rate: matOptNonNegNum("Sales Rate"),
  opening_stock: matOptNonNegInt("Opening Stock"),
  opening_rate: matOptNonNegNum("Opening Rate"),
  rack_address: optStr(100),
});

export function validateMaterialBlankTemplateExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: MATERIAL_BLANK_TEMPLATE_HEADERS,
    headerToField: MATERIAL_HEADER_TO_FIELD,
    rowSchema: materialExcelRowSchema,
    profileLabel: "Material Profile",
  });
}

/* ==========================================================================
   3. Product Analytics Blank Template (4 columns)
   ========================================================================== */
export const PRODUCT_ANALYTICS_BLANK_HEADERS = [
  "Operator Name",
  "Day",
  "Seller SKU",
  "Amazon Product URL",
];

const ANALYTICS_HEADER_TO_FIELD = {
  "operator name": "operatorName",
  day: "day",
  "seller sku": "sku",
  "amazon product url": "url",
};

const VALID_DAYS = new Set([
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);

export function isValidProductAnalyticsUrl(raw) {
  if (raw === undefined || raw === null) return false;
  const trimmed = String(raw).trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  if (!/^https?:\/\//i.test(candidate)) return false;
  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      Boolean(parsed.hostname) &&
      (parsed.hostname.includes(".") || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

const productAnalyticsExcelRowSchema = z.object({
  operatorName: z
    .string()
    .trim()
    .min(1, "Operator Name is required")
    .max(255, "Operator Name must be at most 255 characters"),
  day: z
    .string()
    .trim()
    .refine((v) => VALID_DAYS.has(v.toLowerCase()), {
      message: "Day must be Sunday through Saturday",
    })
    .transform((v) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()),
  sku: z
    .string()
    .trim()
    .min(1, "Seller SKU is required")
    .max(255, "Seller SKU must be at most 255 characters"),
  url: z
    .string()
    .trim()
    .transform((v) => (/^www\./i.test(v) ? `https://${v}` : v))
    .refine((v) => isValidProductAnalyticsUrl(v), {
      message: "Amazon Product URL must be a valid http/https URL",
    }),
});

export function parseAndValidateProductAnalyticsExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: PRODUCT_ANALYTICS_BLANK_HEADERS,
    headerToField: ANALYTICS_HEADER_TO_FIELD,
    rowSchema: productAnalyticsExcelRowSchema,
    profileLabel: "Product Analytics",
  });
}

/* ==========================================================================
   4. Purchase Challan Blank Template (9 columns)
   ========================================================================== */
export const PURCHASE_CHALLAN_BLANK_HEADERS = [
  "Particulars [SKU]",
  "Particulars [Name]",
  "Ord.Qty",
  "Rec.Qty",
  "Rate",
  "PO No",
  "Challan No",
  "Rec.Date",
  "Remarks",
];

const PURCHASE_CHALLAN_HEADER_TO_FIELD = {
  "particulars [sku]": "sku",
  "particulars [name]": "name",
  "ord.qty": "orderedQty",
  "rec.qty": "receivedQty",
  rate: "rate",
  "po no": "poNo",
  "challan no": "challanNo",
  "rec.date": "receivedDate",
  remarks: "remarks",
};

const optNonNegWholeNum = (label) =>
  z
    .string()
    .trim()
    .refine(
      (v) => {
        if (!v) return true;
        const num = Number(v);
        return Number.isFinite(num) && Number.isInteger(num) && num >= 0;
      },
      { message: `${label} must be a non-negative whole number` }
    )
    .transform((v) => (v ? Number(v) : undefined));

export function normalizeSalesChallanDate(raw) {
  if (raw === undefined || raw === null) return undefined;
  const val = String(raw).trim();
  if (!val) return undefined;

  // YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = val.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = val.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  // M/D/YY (SheetJS default short format for date cells when raw: false)
  const mdyShortMatch = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (mdyShortMatch) {
    const month = Number(mdyShortMatch[1]);
    const day = Number(mdyShortMatch[2]);
    const year2 = Number(mdyShortMatch[3]);
    const year = year2 >= 70 ? 1900 + year2 : 2000 + year2;
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  // Excel serial date number (1..80000)
  if (/^\d{4,5}(\.\d+)?$/.test(val)) {
    const serial = Number(val);
    if (serial >= 1 && serial <= 80000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      if (!Number.isNaN(dt.getTime())) {
        return dt.toISOString().split("T")[0];
      }
    }
    return null;
  }

  // Full ISO datetime string (e.g., 2026-12-24T10:00:00.000Z)
  if (/^\d{4}-\d{2}-\d{2}T/.test(val)) {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().split("T")[0];
    }
  }

  return null;
}

export { normalizeSalesChallanDate as normalizePurchaseChallanDate };

const purchaseChallanExcelRowSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, "Particulars [SKU] is required")
    .max(255, "Particulars [SKU] must be at most 255 characters"),
  name: optStr(255),
  orderedQty: optNonNegWholeNum("Ord.Qty"),
  receivedQty: optNonNegWholeNum("Rec.Qty"),
  rate: z
    .string()
    .trim()
    .refine(
      (v) => {
        if (!v) return true;
        const num = Number(v);
        return Number.isFinite(num) && num >= 0;
      },
      { message: "Rate must be a non-negative number" }
    )
    .transform((v) => (v ? Number(v) : undefined)),
  poNo: optStr(100),
  challanNo: optStr(100),
  receivedDate: z
    .string()
    .trim()
    .refine((v) => !v || normalizeSalesChallanDate(v) !== null, {
      message: "Rec.Date must be a valid date (YYYY-MM-DD or DD-MM-YYYY)",
    })
    .transform((v) => (v ? normalizeSalesChallanDate(v) ?? undefined : undefined)),
  remarks: optStr(500),
});

export function parseAndValidatePurchaseChallanExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: PURCHASE_CHALLAN_BLANK_HEADERS,
    headerToField: PURCHASE_CHALLAN_HEADER_TO_FIELD,
    rowSchema: purchaseChallanExcelRowSchema,
    profileLabel: "Purchase Challan",
  });
}

/* ==========================================================================
   5. Sales Challan Blank Template (7 columns)
   ========================================================================== */
export const SALES_CHALLAN_BLANK_HEADERS = [
  "Particulars [SKU]",
  "Particulars [Name]",
  "Quantity",
  "Rate",
  "Dis.Date",
  "Sub C.N",
  "Remarks",
];

const SALES_CHALLAN_HEADER_TO_FIELD = {
  "particulars [sku]": "sku",
  "particulars [name]": "name",
  quantity: "quantity",
  rate: "rate",
  "dis.date": "dispatchDate",
  "sub c.n": "subCn",
  remarks: "remarks",
};

const salesChallanExcelRowSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, "Particulars [SKU] is required")
    .max(255, "Particulars [SKU] must be at most 255 characters"),
  name: optStr(255),
  quantity: z
    .string()
    .trim()
    .refine(
      (v) => {
        if (!v) return true;
        const num = Number(v);
        return Number.isFinite(num) && Number.isInteger(num) && num >= 1;
      },
      { message: "Quantity must be a positive whole number" }
    )
    .transform((v) => (v ? Number(v) : undefined)),
  rate: z
    .string()
    .trim()
    .refine(
      (v) => {
        if (!v) return true;
        const num = Number(v);
        return Number.isFinite(num) && num >= 0;
      },
      { message: "Rate must be a non-negative number" }
    )
    .transform((v) => (v ? Number(v) : undefined)),
  dispatchDate: z
    .string()
    .trim()
    .refine((v) => !v || normalizeSalesChallanDate(v) !== null, {
      message: "Dis.Date must be a valid date (YYYY-MM-DD or DD-MM-YYYY)",
    })
    .transform((v) => (v ? normalizeSalesChallanDate(v) ?? undefined : undefined)),
  subCn: optStr(100),
  remarks: optStr(500),
});

export function parseAndValidateSalesChallanExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: SALES_CHALLAN_BLANK_HEADERS,
    headerToField: SALES_CHALLAN_HEADER_TO_FIELD,
    rowSchema: salesChallanExcelRowSchema,
    profileLabel: "Sales Challan",
  });
}
