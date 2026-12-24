import { z } from "zod";
import { parseAndValidateExcelTemplate } from "./excelTemplateValidator.js";
import {
  gstRegex,
  panRegex,
  ifscRegex,
  pincodeRegex,
  phoneRegex,
  accountNumberRegex,
  emailRegex,
} from "../validations/company.validation.js";

export const LEDGER_BLANK_TEMPLATE_HEADERS = [
  "Ledger Name*",
  "Alias*",
  "Account Head*",
  "Email",
  "Contact Name",
  "Opening Balance*",
  "Credit/Debit",
  "Billing Address 1",
  "Billing Address 2",
  "Billing Address 3",
  "Billing Pincode",
  "Billing Area",
  "Billing City",
  "Billing State",
  "Billing Country",
  "Billing Contact No.",
  "Shipping Address 1",
  "Shipping Address 2",
  "Shipping Address 3",
  "Shipping Pincode",
  "ShippingArea",
  "Shipping City",
  "Shipping State",
  "Shipping Country",
  "Shipping Contact No.",
  "GST No",
  "PAN Number",
  "MSME Numebr",
  "Legal Name",
  "Account No",
  "Holder Name",
  "Bank Name",
  "Branch Name",
  "Account Type",
  "IFSC Code",
  "Credit Debit Limit",
  "Bill Due Days",
  "Ref. Name",
];

const HEADER_TO_FIELD = {
  "ledger name": "partyName",
  alias: "accountCode",
  "account head": "accountHead",
  email: "email",
  "contact name": "contactPerson",
  "opening balance": "openingBalance",
  "credit/debit": "balanceType",
  "billing address 1": "addressLine1",
  "billing address 2": "addressLine2",
  "billing address 3": "addressLine3",
  "billing pincode": "pincode",
  "billing area": "area",
  "billing city": "city",
  "billing state": "state",
  "billing country": "country",
  "billing contact no.": "phone",
  "shipping address 1": "shippingAddress1",
  "shipping address 2": "shippingAddress2",
  "shipping address 3": "shippingAddress3",
  "shipping pincode": "shippingPincode",
  shippingarea: "shippingArea",
  "shipping city": "shippingCity",
  "shipping state": "shippingState",
  "shipping country": "shippingCountry",
  "shipping contact no.": "shippingPhone",
  "gst no": "gstin",
  "pan number": "pan",
  "msme numebr": "msmeNumber",
  "legal name": "legalName",
  "account no": "accountNumber",
  "holder name": "accountHolderName",
  "bank name": "bankName",
  "branch name": "branchName",
  "account type": "accountType",
  "ifsc code": "ifsc",
  "credit debit limit": "creditDebitLimit",
  "bill due days": "billDueDays",
  "ref. name": "refContactName",
};

const optStr = (max = 255) =>
  z
    .string()
    .trim()
    .max(max, `Value must be at most ${max} characters`)
    .transform((v) => (v ? v : undefined));

export const ledgerExcelRowSchema = z.object({
  partyName: z.string().trim().min(1, "Ledger Name is required").max(200),
  accountCode: z
    .string()
    .trim()
    .max(100, "Alias must be at most 100 characters")
    .transform((v) => (v ? v : undefined)),
  accountHead: z.string().trim().min(1, "Account Head is required").max(150),
  email: z
    .string()
    .trim()
    .refine((v) => !v || emailRegex.test(v), { message: "Email must be a valid email address" })
    .transform((v) => (v ? v : undefined)),
  contactPerson: optStr(150),
  openingBalance: z
    .string()
    .trim()
    .min(1, "Opening Balance is required")
    .refine((v) => !Number.isNaN(Number(v)), { message: "Opening Balance must be a valid number" })
    .transform((v) => Number(v)),
  balanceType: z
    .string()
    .trim()
    .refine((v) => !v || ["credit", "debit", "cr", "dr"].includes(v.toLowerCase()), {
      message: "Credit/Debit must be Credit or Debit",
    })
    .transform((v) => (!v ? undefined : v.toLowerCase().startsWith("d") ? "Debit" : "Credit")),
  addressLine1: optStr(300),
  addressLine2: optStr(300),
  addressLine3: optStr(300),
  pincode: z
    .string()
    .trim()
    .refine((v) => !v || pincodeRegex.test(v), {
      message: "Billing Pincode must be a valid 6-digit Indian pincode",
    })
    .transform((v) => (v ? v : undefined)),
  area: optStr(150),
  city: optStr(100),
  state: optStr(100),
  country: optStr(100),
  phone: z
    .string()
    .trim()
    .refine((v) => !v || phoneRegex.test(v), {
      message: "Billing Contact No. must be 10 to 15 digits",
    })
    .transform((v) => (v ? v : undefined)),
  shippingAddress1: optStr(300),
  shippingAddress2: optStr(300),
  shippingAddress3: optStr(300),
  shippingPincode: z
    .string()
    .trim()
    .refine((v) => !v || pincodeRegex.test(v), {
      message: "Shipping Pincode must be a valid 6-digit Indian pincode",
    })
    .transform((v) => (v ? v : undefined)),
  shippingArea: optStr(150),
  shippingCity: optStr(100),
  shippingState: optStr(100),
  shippingCountry: optStr(100),
  shippingPhone: z
    .string()
    .trim()
    .refine((v) => !v || phoneRegex.test(v), {
      message: "Shipping Contact No. must be 10 to 15 digits",
    })
    .transform((v) => (v ? v : undefined)),
  gstin: z
    .string()
    .trim()
    .transform((v) => (v ? v.toUpperCase() : ""))
    .refine((v) => !v || gstRegex.test(v), {
      message: "GST No must be a valid 15-character GSTIN",
    })
    .transform((v) => (v ? v : undefined)),
  pan: z
    .string()
    .trim()
    .transform((v) => (v ? v.toUpperCase() : ""))
    .refine((v) => !v || panRegex.test(v), {
      message: "PAN Number must be a valid 10-character PAN",
    })
    .transform((v) => (v ? v : undefined)),
  msmeNumber: optStr(100),
  legalName: optStr(200),
  accountNumber: z
    .string()
    .trim()
    .refine((v) => !v || accountNumberRegex.test(v), {
      message: "Account No must be 6 to 20 digits",
    })
    .transform((v) => (v ? v : undefined)),
  accountHolderName: optStr(150),
  bankName: optStr(150),
  branchName: optStr(150),
  accountType: optStr(100),
  ifsc: z
    .string()
    .trim()
    .transform((v) => (v ? v.toUpperCase() : ""))
    .refine((v) => !v || ifscRegex.test(v), {
      message: "IFSC Code must be a valid 11-character IFSC",
    })
    .transform((v) => (v ? v : undefined)),
  creditDebitLimit: z
    .string()
    .trim()
    .refine((v) => !v || !Number.isNaN(Number(v)), {
      message: "Credit Debit Limit must be a valid number",
    })
    .transform((v) => (v ? Number(v) : undefined)),
  billDueDays: z
    .string()
    .trim()
    .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
      message: "Bill Due Days must be a non-negative number",
    })
    .transform((v) => (v ? Number(v) : undefined)),
  refContactName: optStr(150),
});

export function parseAndValidateLedgerExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: LEDGER_BLANK_TEMPLATE_HEADERS,
    headerToField: HEADER_TO_FIELD,
    rowSchema: ledgerExcelRowSchema,
    profileLabel: "Ledger Book",
  });
}
