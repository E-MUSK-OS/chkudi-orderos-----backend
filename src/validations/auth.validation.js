import { z } from "zod";

// export const signupSchema = z.object({
//   fullName: z.string().min(3, "Full name must be at least 3 characters"),

//   email: z.string().email("Invalid email address"),

//   password: z.string().min(8, "Password must be at least 8 characters"),
// });

const emailField = (msg = "Invalid email address") =>
  z.string().trim().toLowerCase().email(msg);

const strongPasswordField = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(100, "Password must not exceed 100 characters")
  .regex(
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).+$/,
    "Password must contain uppercase, lowercase, number and special character",
  );

export const signupSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(3, "Full name must be at least 3 characters"),

    email: emailField(),

    password: strongPasswordField,

    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: emailField(),

  password: z.string().min(8, "Password must be at least 8 characters"),

  remember: z.boolean().optional().default(false),
});

export const verifyLoginOtpSchema = z.object({
  otpChallengeToken: z.string().trim().min(1, "OTP challenge token is required"),

  otp: z.string().trim().length(6, "OTP must be 6 digits"),
});

export const resendLoginOtpSchema = z.object({
  otpChallengeToken: z.string().trim().min(1, "OTP challenge token is required"),
});

export const stepUpSchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export const sendOtpSchema = z.object({
  email: emailField("Invalid email"),

  purpose: z.enum(["EMAIL_VERIFICATION", "FORGOT_PASSWORD"]),
});

export const verifyOtpSchema = z.object({
  email: emailField("Invalid email"),

  otp: z.string().trim().length(6, "OTP must be 6 digits"),

  purpose: z.enum(["EMAIL_VERIFICATION", "FORGOT_PASSWORD"]),
});

export const forgotPasswordSchema = z.object({
  email: emailField(),
});

export const resetPasswordSchema = z
  .object({
    resetToken: z.string().trim().min(1, "Reset token is required"),

    newPassword: strongPasswordField,

    confirmPassword: z.string().min(8),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
