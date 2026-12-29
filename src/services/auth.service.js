import bcrypt from "bcrypt";
import {
  findUserByEmail,
  createUser,
  createRefreshToken,
  deleteRefreshToken,
  findRefreshToken,
  findUserProfileById,
  verifyUserEmail,
  updateUserPassword,
} from "../repositories/auth.repository.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
  generateLoginOtpChallengeToken,
  verifyLoginOtpChallengeToken,
} from "../utils/jwt.js";
import { generateUniqueUsername } from "../utils/username.js";
import { generateOTP } from "../utils/otp.js";
import { otpTemplate } from "../mails/templates/otp.template.js";
import { sendMail } from "../mailer/mailer.js";
import {
  createOtp,
  deleteOldOtps,
  countRecentOtps,
  findOtp,
  deleteOtp,
} from "../repositories/otp.repository.js";
import { DUMMY_BCRYPT_HASH } from "../utils/security.js";
import {
  findActiveUserSession,
  markSessionStepUp,
  revokeUserSession,
} from "../repositories/rememberMe.repository.js";
import { readRememberMeCookieFromReq } from "../config/rememberMe.config.js";
import {
  clearRememberMeCookie,
  formatAuthUserResponse,
  hasValidRememberMeForUser,
  issueRememberMeTokenAndCookie,
  issueSessionForUser,
  revokeAllAuthForUserService,
  revokeCurrentRememberMeForLogout,
} from "./rememberMe.service.js";

export const signupService = async ({
  fullName,
  email,
  password,
  confirmPassword,
}) => {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const existingUser = await findUserByEmail(normalizedEmail);

  if (existingUser) {
    throw new Error("Email already registered");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const username = await generateUniqueUsername(fullName);

  const user = await createUser({
    fullName: String(fullName || "").trim(),
    email: normalizedEmail,
    username,
    password: hashedPassword,
    role: "SUPERADMIN",
    isActive: false,
  });

  return {
    user: formatAuthUserResponse(user),
  };
};

export const loginService = async ({ email, password, remember = false, req = null, res = null }) => {
  const user = await findUserByEmail(email);

  if (!user) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new Error("Invalid email or password");
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  if (!user.isActive) {
    if (user.role === "SUPERADMIN" && !user.isLocked) {
      throw new Error(
        "Your account is pending Master Admin approval. You will receive an email once approved."
      );
    }
    throw new Error("Account is inactive");
  }

  if (user.isLocked) {
    throw new Error("Your account has been locked by NetuTechno.");
  }

  const rawRememberCookie = req ? readRememberMeCookieFromReq(req) : null;
  const isRememberTrusted = rawRememberCookie
    ? await hasValidRememberMeForUser({
        rawCookie: rawRememberCookie,
        userId: user.id,
      })
    : false;

  if (!isRememberTrusted) {
    await sendOtpService({
      email: user.email,
      purpose: "LOGIN_VERIFICATION",
    });

    const otpChallengeToken = generateLoginOtpChallengeToken({
      id: user.id,
      email: user.email,
      remember: Boolean(remember),
    });

    return {
      requiresOtp: true,
      email: user.email,
      otpChallengeToken,
    };
  }

  const { accessToken, refreshToken } = await issueSessionForUser({
    user,
    authMethod: "PASSWORD",
    req,
  });

  if (req && res && !remember && rawRememberCookie) {
    await revokeCurrentRememberMeForLogout({
      rawCookie: rawRememberCookie,
      req,
      res,
    });
  }

  return {
    requiresOtp: false,
    user: formatAuthUserResponse(user),
    accessToken,
    refreshToken,
  };
};

export const verifyLoginOtpService = async ({
  otpChallengeToken,
  otp,
  req = null,
  res = null,
}) => {
  let payload;
  try {
    payload = verifyLoginOtpChallengeToken(otpChallengeToken);
  } catch {
    throw new Error("Login verification session expired. Please login again.");
  }

  const { email, remember } = payload;

  const savedOtp = await findOtp({
    email,
    otp,
    purpose: "LOGIN_VERIFICATION",
  });

  if (!savedOtp) {
    throw new Error("Invalid OTP");
  }

  if (savedOtp.expiresAt < new Date()) {
    await deleteOtp(savedOtp.id);
    throw new Error("OTP has expired");
  }

  const user = await findUserByEmail(email);

  if (!user) {
    throw new Error("User not found");
  }

  if (!user.isActive) {
    if (user.role === "SUPERADMIN" && !user.isLocked) {
      throw new Error(
        "Your account is pending Master Admin approval. You will receive an email once approved."
      );
    }
    throw new Error("Account is inactive");
  }

  if (user.isLocked) {
    throw new Error("Your account has been locked by NetuTechno.");
  }

  await deleteOtp(savedOtp.id);
  const { accessToken, refreshToken } = await issueSessionForUser({
    user,
    authMethod: "PASSWORD",
    req,
  });

  if (req && res) {
    if (remember) {
      await issueRememberMeTokenAndCookie({ user, req, res });
    } else {
      clearRememberMeCookie(req, res);
    }
  }

  return {
    user: formatAuthUserResponse(user),
    accessToken,
    refreshToken,
  };
};

export const resendLoginOtpService = async ({ otpChallengeToken }) => {
  let payload;
  try {
    payload = verifyLoginOtpChallengeToken(otpChallengeToken);
  } catch {
    throw new Error("Login verification session expired. Please login again.");
  }

  await sendOtpService({
    email: payload.email,
    purpose: "LOGIN_VERIFICATION",
  });

  return true;
};

export const logoutService = async (refreshToken, options = {}) => {
  const { rawRememberCookie = null, sessionId = null, req = null, res = null } = options;

  if (refreshToken) {
    try {
      verifyRefreshToken(refreshToken);
    } catch {
      // Allow logout to proceed so cookie/session revocation always completes
    }
    await deleteRefreshToken(refreshToken);
  }

  if (sessionId) {
    await revokeUserSession(sessionId);
  }

  if (req && res) {
    await revokeCurrentRememberMeForLogout({
      rawCookie: rawRememberCookie,
      req,
      res,
    });
  }

  return true;
};

export const stepUpAuthService = async ({ userId, sessionId, password, req }) => {
  const user = await findUserProfileById(userId);
  const fullUser = user ? await findUserByEmail(user.email) : null;
  if (!fullUser || !fullUser.isActive || fullUser.isLocked) {
    throw new Error("Account unavailable");
  }

  const isMatch = await bcrypt.compare(password, fullUser.password);
  if (!isMatch) {
    throw new Error("Incorrect password");
  }

  if (sessionId) {
    await markSessionStepUp(sessionId, fullUser.id);
    const payload = {
      id: fullUser.id,
      email: fullUser.email,
      role: fullUser.role,
      sid: sessionId,
      authMethod: "PASSWORD",
      tokenVersion: fullUser.tokenVersion ?? 1,
    };
    return {
      accessToken: generateAccessToken(payload, { expiresIn: "1h" }),
    };
  }

  const { accessToken, refreshToken } = await issueSessionForUser({
    user: fullUser,
    authMethod: "PASSWORD",
    req,
  });
  return { accessToken, refreshToken };
};

export const refreshTokenService = async (refreshToken) => {
  if (!refreshToken) {
    throw new Error("Refresh token is required");
  }

  const decoded = verifyRefreshToken(refreshToken);

  const savedToken = await findRefreshToken(refreshToken);

  if (!savedToken) {
    throw new Error("Invalid refresh token");
  }

  if (savedToken.expiresAt && savedToken.expiresAt < new Date()) {
    await deleteRefreshToken(refreshToken);
    throw new Error("Refresh token expired");
  }

  const user = savedToken.user;
  if (!user || !user.isActive || user.isLocked) {
    await deleteRefreshToken(refreshToken);
    throw new Error("Account unavailable");
  }

  if ((user.tokenVersion ?? 1) !== (decoded.tokenVersion ?? 1)) {
    await deleteRefreshToken(refreshToken);
    throw new Error("Session has been invalidated. Please sign in again.");
  }

  let authMethod = "PASSWORD";
  if (decoded.sid) {
    const activeSession = await findActiveUserSession(decoded.sid);
    if (!activeSession || activeSession.userId !== user.id) {
      await deleteRefreshToken(refreshToken);
      throw new Error("Session expired or revoked. Please sign in again.");
    }
    authMethod = activeSession.authMethod || "PASSWORD";
  }

  const accessPayload = {
    id: user.id,
    email: user.email,
    role: user.role,
    tokenVersion: user.tokenVersion ?? 1,
    ...(decoded.sid ? { sid: decoded.sid, authMethod } : {}),
  };

  const refreshPayload = {
    id: user.id,
    email: user.email,
    role: user.role,
    tokenVersion: user.tokenVersion ?? 1,
    ...(decoded.sid ? { sid: decoded.sid } : {}),
  };

  const newAccessToken = generateAccessToken(
    accessPayload,
    authMethod === "REMEMBER_ME" ? { expiresIn: "1h" } : undefined
  );

  const newRefreshToken = generateRefreshToken(refreshPayload);

  await deleteRefreshToken(refreshToken);

  const expiresAt = new Date();

  expiresAt.setDate(expiresAt.getDate() + 7);

  await createRefreshToken({
    token: newRefreshToken,
    userId: user.id,
    expiresAt,
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
};

export const getMeService = async (userId) => {
  const user = await findUserProfileById(userId);

  if (!user) {
    throw new Error("User not found");
  }

  const allowed =
    user.allowedPages && user.allowedPages.length > 0
      ? user.allowedPages
      : user.userMapping?.allowedPages || [];

  return {
    ...user,
    allowedPages: allowed,
    userMapping: user.userMapping
      ? {
          ...user.userMapping,
          allowedPages: allowed,
          superAdmin:
            user.userMapping.superAdmin ||
            (user.userMapping.admin?.role === "SUPERADMIN" ? user.userMapping.admin : null),
          admin:
            user.role === "ADMIN" && user.userMapping.admin?.role === "SUPERADMIN"
              ? null
              : user.userMapping.admin,
        }
      : null,
  };
};

export const sendOtpService = async ({ email, purpose }) => {
  const user = await findUserByEmail(email);

  if (!user) {
    throw new Error("User not found");
  }

  const normalizedEmail = String(user.email || email).trim().toLowerCase();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  const otpCount = await countRecentOtps({
    email: normalizedEmail,
    purpose,
    from: oneHourAgo,
  });

  if (otpCount >= 5) {
    throw new Error("Too many OTP requests. Please try again later.");
  }

  await deleteOldOtps({
    email: normalizedEmail,
    purpose,
  });

  const otp = generateOTP();

  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

  await createOtp({
    email: normalizedEmail,
    otp,
    purpose,
    expiresAt,
    verified: false,
  });

  await sendMail({
    to: user.email,

    subject:
      purpose === "LOGIN_VERIFICATION"
        ? "Login Verification OTP"
        : purpose === "EMAIL_VERIFICATION"
          ? "Verify Your Email"
          : "Reset Password OTP",

    html: otpTemplate({
      fullName: user.fullName,
      otp,
      title:
        purpose === "LOGIN_VERIFICATION"
          ? "Verify Login"
          : purpose === "EMAIL_VERIFICATION"
            ? "Verify Email"
            : "Reset Password",

      message:
        purpose === "LOGIN_VERIFICATION"
          ? "Use the OTP below to verify your login."
          : purpose === "EMAIL_VERIFICATION"
            ? "Use the OTP below to verify your email."
            : "Use the OTP below to reset your password.",
    }),
  });

  return true;
};

export const forgotPasswordService = async ({ email }) => {
  const user = await findUserByEmail(email);

  if (!user) {
    throw new Error("User not found");
  }

  await sendOtpService({
    email,
    purpose: "FORGOT_PASSWORD",
  });

  return true;
};

export const verifyOtpService = async ({ email, otp, purpose }) => {
  const savedOtp = await findOtp({
    email,
    otp,
    purpose,
  });

  if (!savedOtp) {
    throw new Error("Invalid OTP");
  }

  if (savedOtp.expiresAt < new Date()) {
    await deleteOtp(savedOtp.id);

    throw new Error("OTP has expired");
  }

  const user = await findUserByEmail(email);

  if (!user) {
    throw new Error("User not found");
  }

  // ==============================
  // Email Verification
  // ==============================

  if (purpose === "EMAIL_VERIFICATION") {
    await verifyUserEmail(user.id);

    await deleteOtp(savedOtp.id);

    return {
      type: "EMAIL_VERIFICATION",
    };
  }

  // ==============================
  // Forgot Password
  // ==============================

  const resetToken = generatePasswordResetToken({
    id: user.id,

    email: user.email,
  });

  await deleteOtp(savedOtp.id);

  return {
    type: "FORGOT_PASSWORD",

    resetToken,
  };
};

export const resetPasswordService = async ({ resetToken, newPassword }) => {
  let payload;

  try {
    payload = verifyPasswordResetToken(resetToken);
  } catch (error) {
    throw new Error("Invalid or expired reset token");
  }

  const user = await findUserByEmail(payload.email);

  if (!user) {
    throw new Error("User not found");
  }

  // 3. Check New Password != Old Password  👈 અહીં
  const isSamePassword = await bcrypt.compare(newPassword, user.password);

  if (isSamePassword) {
    throw new Error("New password must be different from the current password");
  }

  // 4. Hash New Password
  const hashedPassword = await bcrypt.hash(newPassword, 10);

  // 5. Update Password
  await updateUserPassword(user.id, hashedPassword);

  // 6. Logout All Devices (revokes sessions, remember-me tokens, refresh tokens, increments tokenVersion)
  await revokeAllAuthForUserService(user.id, "PASSWORD_RESET");

  return true;
};
