import { z } from "zod";
import { parseAndValidateExcelTemplate } from "./excelTemplateValidator.js";
import {
  panRegex,
  ifscRegex,
  phoneRegex,
  accountNumberRegex,
  emailRegex,
} from "../validations/company.validation.js";

export const EMPLOYEE_BLANK_TEMPLATE_HEADERS = [
  "Employee ID*",
  "Machine Code",
  "Full Name*",
  "Gender",
  "Department",
  "Designation",
  "Mobile No*",
  "Email",
  "Aadhar No",
  "PAN No",
  "Bank Name",
  "Account Number",
  "IFSC Code",
];

const HEADER_TO_FIELD = {
  "employee id": "employeeId",
  "machine code": "machineCode",
  "full name": "fullName",
  gender: "gender",
  department: "department",
  designation: "designation",
  "mobile no": "contactNo",
  email: "email",
  "aadhar no": "aadharNo",
  "pan no": "panNo",
  "bank name": "bankName",
  "account number": "accountNumber",
  "ifsc code": "ifscCode",
};

const aadharRegex = /^[0-9]{12}$/;

const optStr = (max = 150) =>
  z
    .string()
    .trim()
    .max(max, `Value must be at most ${max} characters`)
    .transform((v) => (v ? v : undefined));

export const employeeExcelRowSchema = z.object({
  employeeId: z
    .string()
    .trim()
    .max(50, "Employee ID must be at most 50 characters")
    .transform((v) => (v ? v : "")),
  machineCode: optStr(50),
  fullName: z.string().trim().min(1, "Full Name is required").max(150),
  gender: optStr(30),
  department: optStr(100),
  designation: optStr(100),
  contactNo: z
    .string()
    .trim()
    .refine((v) => phoneRegex.test(v), {
      message: "Mobile No must be 10 to 15 digits",
    }),
  email: z
    .string()
    .trim()
    .refine((v) => !v || emailRegex.test(v), { message: "Email must be a valid email address" })
    .transform((v) => (v ? v : undefined)),
  aadharNo: z
    .string()
    .trim()
    .refine((v) => !v || aadharRegex.test(v), {
      message: "Aadhar No must be a valid 12-digit number",
    })
    .transform((v) => (v ? v : undefined)),
  panNo: z
    .string()
    .trim()
    .transform((v) => (v ? v.toUpperCase() : ""))
    .refine((v) => !v || panRegex.test(v), {
      message: "PAN No must be a valid 10-character PAN",
    })
    .transform((v) => (v ? v : undefined)),
  bankName: optStr(150),
  accountNumber: z
    .string()
    .trim()
    .refine((v) => !v || accountNumberRegex.test(v), {
      message: "Account Number must be 6 to 20 digits",
    })
    .transform((v) => (v ? v : undefined)),
  ifscCode: z
    .string()
    .trim()
    .transform((v) => (v ? v.toUpperCase() : ""))
    .refine((v) => !v || ifscRegex.test(v), {
      message: "IFSC Code must be a valid 11-character IFSC",
    })
    .transform((v) => (v ? v : undefined)),
});

export function parseAndValidateEmployeeExcel(buffer) {
  return parseAndValidateExcelTemplate(buffer, {
    blankHeaders: EMPLOYEE_BLANK_TEMPLATE_HEADERS,
    headerToField: HEADER_TO_FIELD,
    rowSchema: employeeExcelRowSchema,
    profileLabel: "Employee Profile",
  });
}
