import { z } from "zod";

export const updateSalaryDetailsSchema = z.object({
  basicSalary: z.coerce.number().min(0).optional(),
  workingDayMode: z.string().optional(),
  workingDays: z.coerce.number().int().min(1).max(366).optional(),
  workingHoursPerDay: z.coerce.number().min(0).max(24).optional(),
  totalHours: z.coerce.number().min(0).optional(),
  wageRate: z.coerce.number().min(0).optional(),
  otRatePercent: z.coerce.number().min(0).optional(),
  otRatePerHour: z.coerce.number().min(0).optional(),
  transportAllowance: z.coerce.number().min(0).optional(),
  medicalAllowance: z.coerce.number().min(0).optional(),
});

export const createAbsentRecordSchema = z.object({
  financialYear: z.string().optional().default("2026-2027"),
  monthName: z.string(),
  monthIndex: z.coerce.number().int().min(0).max(11).optional().default(0),
  periodStartDate: z.string().optional().nullable(),
  periodEndDate: z.string().optional().nullable(),
  periodString: z.string().optional().nullable(),
  absentHours: z.coerce.number().min(0).default(0),
  overtimeHours: z.coerce.number().min(0).default(0),
});

export const updateAbsentRecordSchema = z.object({
  periodStartDate: z.string().optional().nullable(),
  periodEndDate: z.string().optional().nullable(),
  periodString: z.string().optional().nullable(),
  absentHours: z.coerce.number().min(0).default(0),
  overtimeHours: z.coerce.number().min(0).default(0),
});

