import { z } from "zod";

const optionalString = z.string().trim().optional().nullable();

export const createJournalVoucherSchema = z.object({
  voucherNo: z.coerce.number().int().positive("J.V. No. must be a positive integer").optional(),
  date: z.string().min(1, "Date is required"),
  creditAccountId: optionalString,
  creditAccountName: z.string().trim().min(1, "Credit A/C is required"),
  debitAccountId: optionalString,
  debitAccountName: z.string().trim().min(1, "Debit A/C is required"),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  narration: optionalString,
  refNo: optionalString,
  preparedBy: optionalString,
});

export const updateJournalVoucherSchema = createJournalVoucherSchema.partial();
