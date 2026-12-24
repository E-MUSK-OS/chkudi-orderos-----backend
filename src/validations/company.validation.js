import { z } from "zod";

// Helper to sanitize & validate GST number
export const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;

export const createCompanyDraftSchema = z.object({
  gstNumber: z
    .string()
    .trim()
    .min(15, "GST Number must be 15 characters")
    .max(15, "GST Number must be 15 characters")
    .transform((val) => val.toUpperCase()),
  companyName: z.string().trim().optional(),
  branchName: z.string().trim().optional().nullable(),
  parentCompanyName: z.string().trim().optional().nullable(),
  parentCompanyId: z.string().trim().optional().nullable(),
  companyCode: z.string().trim().optional(),
  ownerName: z.string().trim().optional(),
}).passthrough();

export const createCompanySchema = z.object({
  companyName: z.string().trim().min(1, "Company Name is required"),
  companyCode: z.string().trim().optional().default(""),
  ownerName: z.string().trim().optional().default(""),
  gstNumber: z
    .string()
    .trim()
    .min(15, "GST Number must be 15 characters")
    .max(15, "GST Number must be 15 characters")
    .transform((val) => val.toUpperCase()),
  panNumber: z.string().trim().optional().nullable(),
  email: z.string().trim().optional().nullable().or(z.literal("")),
  phone: z.string().trim().optional().nullable(),

  // General Details
  legalName: z.string().trim().optional().nullable(),
  brandName: z.string().trim().optional().nullable(),
  abbreviation: z.string().trim().optional().nullable(),
  businessType: z.string().trim().optional().nullable(),
  website: z.string().trim().optional().nullable(),

  // Legacy Address
  addressLine1: z.string().trim().optional().nullable(),
  addressLine2: z.string().trim().optional().nullable(),
  city: z.string().trim().optional().nullable(),
  state: z.string().trim().optional().nullable().default("Gujarat"),
  stateCode: z.string().trim().optional().nullable().default("24"),
  pincode: z.string().trim().optional().nullable(),

  // Contact Details - Billing
  billingAddress1: z.string().trim().optional().nullable(),
  billingAddress2: z.string().trim().optional().nullable(),
  billingAddress3: z.string().trim().optional().nullable(),
  billingPincode: z.string().trim().optional().nullable(),
  billingArea: z.string().trim().optional().nullable(),
  billingCity: z.string().trim().optional().nullable(),
  billingState: z.string().trim().optional().nullable(),
  billingCountry: z.string().trim().optional().nullable(),
  billingContactName: z.string().trim().optional().nullable(),
  billingContactNo: z.string().trim().optional().nullable(),

  // Contact Details - Shipping
  shippingSameAsBilling: z.boolean().optional().default(true),
  shippingAddress1: z.string().trim().optional().nullable(),
  shippingAddress2: z.string().trim().optional().nullable(),
  shippingAddress3: z.string().trim().optional().nullable(),
  shippingPincode: z.string().trim().optional().nullable(),
  shippingArea: z.string().trim().optional().nullable(),
  shippingCity: z.string().trim().optional().nullable(),
  shippingState: z.string().trim().optional().nullable(),
  shippingCountry: z.string().trim().optional().nullable(),
  shippingContactName: z.string().trim().optional().nullable(),
  shippingContactNo: z.string().trim().optional().nullable(),

  // Accounting Details - Legal
  tanNumber: z.string().trim().optional().nullable(),
  cstNumber: z.string().trim().optional().nullable(),
  fssaiNumber: z.string().trim().optional().nullable(),
  tradeCategory: z.string().trim().optional().nullable(),
  msmeNumber: z.string().trim().optional().nullable(),

  // Bank Info
  bankName: z.string().trim().optional().nullable(),
  accountHolderName: z.string().trim().optional().nullable(),
  accountName: z.string().trim().optional().nullable(),
  accountNumber: z.string().trim().optional().nullable(),
  ifscCode: z.string().trim().optional().nullable(),
  accountType: z.string().trim().optional().nullable(),
  branchName: z.string().trim().optional().nullable(),
  upiId: z.string().trim().optional().nullable(),
  clientCode: z.string().trim().optional().nullable(),
  productCode: z.string().trim().optional().nullable(),

  // Invoice & Other
  taxInvoicePrefix: z.string().trim().optional().nullable(),
  taxInvoiceNext: z.string().trim().optional().nullable(),
  retailInvoicePrefix: z.string().trim().optional().nullable(),
  retailInvoiceNext: z.string().trim().optional().nullable(),
  considerInPnL: z.string().trim().optional().nullable(),

  // Logo & Signature
  logoUrl: z.string().trim().optional().nullable(),
  signatureUrl: z.string().trim().optional().nullable(),
  completionPercentage: z.number().optional().nullable(),
  registrationDate: z.string().trim().optional().nullable(),

  status: z.enum(["ACTIVE", "DRAFT", "INACTIVE"]).optional().default("ACTIVE"),
  isDefault: z.boolean().optional().default(false),
}).passthrough();

export const updateCompanySchema = createCompanySchema.partial().passthrough();


export const createCompanyBranchSchema = z.object({
  companyId: z.string().trim().optional(),
  branchName: z.string().trim().min(1, "Branch name is required"),
  gstNumber: z
    .string()
    .trim()
    .min(15, "GST Number must be 15 characters")
    .max(15, "GST Number must be 15 characters")
    .transform((val) => val.toUpperCase()),
  status: z.string().trim().optional().default("ACTIVE"),
}).passthrough();

export const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const pincodeRegex = /^[1-9][0-9]{5}$/;
export const phoneRegex = /^\+?[0-9]{10,15}$/;
export const accountNumberRegex = /^[0-9]{6,20}$/;
export const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const optionalTrimmed = (max = 255) =>
  z
    .string()
    .trim()
    .max(max, `Value must be at most ${max} characters`)
    .optional()
    .transform((val) => (val ? val : undefined));

export const companyExcelRowSchema = z.object({
  companyCode: z
    .string()
    .trim()
    .max(50, "Company Code must be at most 50 characters")
    .transform((val) => (val ? val.toUpperCase() : "")),
  companyName: z
    .string()
    .trim()
    .min(1, "Company Name is required")
    .max(200, "Company Name must be at most 200 characters"),
  ownerName: z
    .string()
    .trim()
    .min(1, "Owner Name is required")
    .max(150, "Owner Name must be at most 150 characters"),
  gstNumber: z
    .string()
    .trim()
    .transform((val) => val.toUpperCase())
    .refine((val) => gstRegex.test(val), {
      message: "GST Number must be a valid 15-character GSTIN (e.g. 24AAACA1234A1Z5)",
    }),
  panNumber: z
    .string()
    .trim()
    .transform((val) => (val ? val.toUpperCase() : ""))
    .refine((val) => !val || panRegex.test(val), {
      message: "PAN Number must be a valid 10-character PAN (e.g. AAACA1234A)",
    })
    .transform((val) => (val ? val : undefined)),
  email: z
    .string()
    .trim()
    .refine((val) => !val || emailRegex.test(val), {
      message: "Email must be a valid email address",
    })
    .transform((val) => (val ? val : undefined)),
  phone: z
    .string()
    .trim()
    .refine((val) => !val || phoneRegex.test(val), {
      message: "Phone must be 10 to 15 digits",
    })
    .transform((val) => (val ? val : undefined)),
  addressLine1: optionalTrimmed(300),
  city: optionalTrimmed(100),
  state: optionalTrimmed(100),
  pincode: z
    .string()
    .trim()
    .refine((val) => !val || pincodeRegex.test(val), {
      message: "Pincode must be a valid 6-digit Indian pincode",
    })
    .transform((val) => (val ? val : undefined)),
  bankName: optionalTrimmed(150),
  accountNumber: z
    .string()
    .trim()
    .refine((val) => !val || accountNumberRegex.test(val), {
      message: "Account Number must be 6 to 20 digits",
    })
    .transform((val) => (val ? val : undefined)),
  ifscCode: z
    .string()
    .trim()
    .transform((val) => (val ? val.toUpperCase() : ""))
    .refine((val) => !val || ifscRegex.test(val), {
      message: "IFSC Code must be a valid 11-character IFSC (e.g. HDFC0000123)",
    })
    .transform((val) => (val ? val : undefined)),
});
