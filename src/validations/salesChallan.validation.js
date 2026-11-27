import { z } from "zod";
import { gstValidationSchema } from "./party.validation.js";

export const salesChallanItemSchema = z.object({
  id: z.string().optional(),
  itemNo: z.coerce.number().default(1),
  sku: z.string().trim().min(1, "SKU is required."),
  name: z.string().trim().optional().nullable().default(""),
  size: z.string().trim().optional().nullable(),
  soNo: z.string().trim().optional().nullable(),
  orderQty: z.coerce.number().optional().default(0),
  deliveredQty: z.coerce.number().optional().default(0),
  realStock: z.coerce.number().optional().default(0),
  quantity: z.coerce.number().optional().default(1),
  rate: z.coerce.number().default(0),
  amount: z.coerce.number().optional(),
  dispatchDate: z.string().optional().nullable(),
  subCn: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  printBarcode: z.boolean().default(true),
});

export const createSalesChallanSchema = z.object({
  partyId: z.string().optional().nullable(),
  partyName: z.string().trim().min(1, "Party name is required."),
  contactNo: z.string().trim().optional().nullable(),
  gstin: gstValidationSchema.optional(),
  challanNo: z.string().trim().optional(),
  challanRefNo: z.string().trim().optional().nullable(),
  refParty: z.string().trim().optional().nullable(),
  challanDate: z.string().optional().nullable(),
  challanFor: z.string().trim().default("Sales"),
  salesFor: z.string().trim().default("Product"),
  stockOutFrom: z.string().trim().default("General"),
  companyId: z.string().trim().optional().nullable(),
  companyName: z.string().trim().optional().nullable(),
  branchId: z.string().trim().optional().nullable(),
  branchName: z.string().trim().optional().nullable(),
  consigneeName: z.string().trim().default("Not Applicable"),
  deliveryBy: z.string().trim().default("Buyer"),
  preparedBy: z.string().trim().optional().nullable(),
  deliveryTerms: z.string().trim().optional().nullable(),
  additionalExpense: z.coerce.number().optional().default(0),
  additionalExpenses: z.array(z.object({
    itemNo: z.coerce.number().optional(),
    particulars: z.string().trim().optional().default(""),
    serviceProviderName: z.string().trim().optional().default(""),
    serviceProviderId: z.string().optional().nullable(),
    lrNo: z.string().trim().optional().default(""),
    amount: z.coerce.number().optional().default(0),
  })).optional().default([]),
  invoiceStatus: z.string().trim().optional().default("Pending"),
  items: z.array(salesChallanItemSchema).min(1, "At least one item is required in the challan."),
});

export const updateSalesChallanSchema = createSalesChallanSchema.partial();
