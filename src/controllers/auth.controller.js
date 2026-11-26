import {
  signupSchema,
  loginSchema,
  stepUpSchema,
  sendOtpSchema,
  verifyOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../validations/auth.validation.js";
import {
  signupService,
  loginService,
  logoutService,
  stepUpAuthService,
  refreshTokenService,
  getMeService,
  sendOtpService,
  verifyOtpService,
  forgotPasswordService,
  resetPasswordService,
} from "../services/auth.service.js";
import {
  clearRememberMeCookie,
  listUserDevicesService,
  rememberLoginService,
  revokeAllAuthForUserService,
  revokeUserDeviceService,
} from "../services/rememberMe.service.js";
import { readRememberMeCookieFromReq } from "../config/rememberMe.config.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { resendOtpService } from "../repositories/auth.repository.js";
import { ZodError } from "zod";

export const signup = async (req, res) => {
  try {
    const data = signupSchema.parse(req.body);

    const result = await signupService(data);

    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const login = async (req, res) => {
  try {
    const data = loginSchema.parse(req.body);

    const result = await loginService({ ...data, req, res });
    res.setHeader("Cache-Control", "no-store, private");

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: result,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const logout = async (req, res) => {
  try {
    const refreshToken = req.body?.refreshToken || null;
    const rawRememberCookie = readRememberMeCookieFromReq(req);

    let sessionId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const decoded = verifyAccessToken(authHeader.split(" ")[1]);
        sessionId = decoded?.sid || null;
      } catch {}
    }

    await logoutService(refreshToken, {
      rawRememberCookie,
      sessionId,
      req,
      res,
    });

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    const tokens = await refreshTokenService(refreshToken);

    return res.status(200).json({
      success: true,
      message: "Token refreshed successfully",
      data: tokens,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(401).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await getMeService(req.user.actualId || req.user.id);

    return res.status(200).json({
      success: true,
      message: "User fetched successfully",
      data: user,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(404).json({
      success: false,
      message: error.message,
    });
  }
};

export const sendOtp = async (req, res) => {
  try {
    const data = sendOtpSchema.parse(req.body);

    await sendOtpService(data);

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const verifyOtp = async (req, res) => {
  try {
    const data = verifyOtpSchema.parse(req.body);

    const result = await verifyOtpService(data);

    if (result.type === "EMAIL_VERIFICATION") {
      return res.status(200).json({
        success: true,

        message: "Email verified successfully.",
      });
    }

    return res.status(200).json({
      success: true,

      message: "OTP verified successfully.",

      resetToken: result.resetToken,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const data = forgotPasswordSchema.parse(req.body);

    await forgotPasswordService(data);

    return res.status(200).json({
      success: true,
      message: "Password reset OTP sent successfully.",
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const data = resetPasswordSchema.parse(req.body);

    await resetPasswordService(data);

    return res.status(200).json({
      success: true,
      message: "Password reset successfully.",
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const resendOtp = async (req, res) => {
  try {
    const data = sendOtpSchema.parse(req.body);

    await resendOtpService(data);

    return res.status(200).json({
      success: true,
      message: "OTP resent successfully.",
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};


export const rememberLogin = async (req, res) => {
  try {
    const rawCookie = readRememberMeCookieFromReq(req);
    const outcome = await rememberLoginService({ rawCookie, req, res });

    if (!outcome.authenticated) {
      // Uniform 401 response prevents leaking selector existence or failure cause
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Session restored",
      data: {
        ...outcome.data,
        requiresStepUp: Boolean(outcome.requiresStepUp),
      },
    });
  } catch {
    // Fail closed if DB or internal dependency fails
    clearRememberMeCookie(req, res);
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
    });
  }
};

export const stepUpAuth = async (req, res) => {
  try {
    const { password } = stepUpSchema.parse(req.body);
    const result = await stepUpAuthService({
      userId: req.user.actualId || req.user.id,
      sessionId: req.sessionId,
      password,
      req,
    });
    res.setHeader("Cache-Control", "no-store, private");
    return res.status(200).json({
      success: true,
      message: "Identity confirmed",
      data: result,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: error.issues[0].message,
      });
    }
    return res.status(401).json({
      success: false,
      message: error.message || "Incorrect password",
    });
  }
};

export const getSessions = async (req, res) => {
  try {
    const devices = await listUserDevicesService(
      req.user.actualId || req.user.id,
      readRememberMeCookieFromReq(req)
    );
    return res.status(200).json({
      success: true,
      data: devices,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to load active sessions",
    });
  }
};

export const revokeSession = async (req, res) => {
  try {
    const revoked = await revokeUserDeviceService({
      userId: req.user.actualId || req.user.id,
      tokenId: req.params.id,
      rawCookie: readRememberMeCookieFromReq(req),
      req,
      res,
    });
    if (!revoked) {
      return res.status(404).json({
        success: false,
        message: "Device session not found",
      });
    }
    return res.status(200).json({
      success: true,
      message: "Device session revoked",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to revoke device session",
    });
  }
};

export const revokeAllSessions = async (req, res) => {
  try {
    await revokeAllAuthForUserService(
      req.user.actualId || req.user.id,
      "USER_LOGOUT_ALL"
    );
    clearRememberMeCookie(req, res);
    return res.status(200).json({
      success: true,
      message: "Signed out from all devices",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to sign out all devices",
    });
  }
};
