import { z } from "zod";
import { parseAndValidateExcelTemplate } from "./excelTemplateValidator.js";

export const SALARIED_BLANK_TEMPLATE_HEADERS = [
  "Employee ID*",
  "Employee Name*",
  "Month*",
  "Period",
  "Absent Hours*",
  "Overtime Hours*",
  "Financial Year",
];

const HEADER_TO_FIELD = {
  "employee id": "employeeId",
  "employee name": "employeeName",
  month: "monthName",
  period: "period",
  "absent hours": "absentHours",
  "overtime hours": "overtimeHours",
  "financial year": "financialYear",
};

const nonNegNumber = (label) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0;
    }, {
      message: `${label} must be a non-negative number`,
    })
    .transform((v) => Number(v));

export const salariedExcelRowSchema = z.object({
  employeeId: z.string().trim().min(1, "Employee ID is required").max(50),
  employeeName: z.string().trim().min(1, "Employee Name is required").max(150),
  monthName: z.string().trim().min(1, "Month is required").max(50),
  period: z
    .string()
    .trim()
    .max(100)
    .transform((v) => (v ? v : undefined)),
  absentHours: nonNegNumber("Absent Hours"),
  overtimeHours: nonNegNumber("Overtime Hours"),
  financialYear: z
    .string()
    .trim()
    .max(20)
    .transform((v) => (v ? v : undefined)),
});

export function parseAndValidateSalariedExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: SALARIED_BLANK_TEMPLATE_HEADERS,
    headerToField: HEADER_TO_FIELD,
    rowSchema: salariedExcelRowSchema,
    profileLabel: "Salaried Profile",
  });
}
