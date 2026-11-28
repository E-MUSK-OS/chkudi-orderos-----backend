import { z } from "zod";

const optionalString = z.string().trim().optional().nullable();
const optionalNumber = z.coerce.number().optional().nullable();

export const createCashVoucherSchema = z.object({
  entryType: z.enum(["Payment", "Advanced Payment", "Receipt", "Advance Receipt"]),
  voucherNo: z.coerce.number().int().positive("Voucher No. must be a positive integer").optional(),
  date: z.string().min(1, "Date is required"),
  cashBookId: optionalString,
  cashBookName: z.string().trim().min(1, "Cash Book is required"),
  partyId: optionalString,
  partyName: z.string().trim().min(1, "Account / Ledger / Party is required"),
  accountCode: optionalString,
  outstandingBalance: optionalNumber,
  address: optionalString,
  groupName: optionalString,
  refNo: optionalString,
  narration: optionalString,
  amount: z.coerce.number().nonnegative("Amount must be 0 or greater"),
  openingPayment: z.coerce.number().nonnegative().optional().default(0),
  preparedBy: optionalString,
});

export const updateCashVoucherSchema = createCashVoucherSchema.partial();
