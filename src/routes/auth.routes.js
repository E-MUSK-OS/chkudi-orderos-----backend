import { Router } from "express";
import {
  signup,
  login,
  verifyLoginOtp,
  resendLoginOtp,
  logout,
  rememberLogin,
  stepUpAuth,
  getSessions,
  revokeSession,
  revokeAllSessions,
  refreshToken,
  getMe,
  sendOtp,
  verifyOtp,
  forgotPassword,
  resetPassword,
  resendOtp,
} from "../controllers/auth.controller.js";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  issueCsrfTokenController,
  verifyCsrfAndOrigin,
} from "../middleware/csrf.middleware.js";
import {
  loginRateLimiter,
  rememberMeRateLimiter,
} from "../middleware/rateLimit.middleware.js";

const router = Router();

router.get("/csrf-token", issueCsrfTokenController);
router.post("/signup", signup);
router.post("/login", loginRateLimiter, login);
router.post("/verify-login-otp", loginRateLimiter, verifyLoginOtp);
router.post("/resend-login-otp", loginRateLimiter, resendLoginOtp);
router.post("/remember-login", rememberMeRateLimiter, verifyCsrfAndOrigin, rememberLogin);
router.post("/logout", verifyCsrfAndOrigin, logout);
router.post("/step-up", verifyJWT, verifyCsrfAndOrigin, stepUpAuth);
router.get("/sessions", verifyJWT, getSessions);
router.delete("/sessions/:id", verifyJWT, verifyCsrfAndOrigin, revokeSession);
router.post("/sessions/revoke-all", verifyJWT, verifyCsrfAndOrigin, revokeAllSessions);
router.post("/refresh-token", refreshToken);
router.post("/send-otp", sendOtp);
router.post("/verify-otp", verifyOtp);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);
router.post("/resend-otp", resendOtp);

router.get("/me", verifyJWT, getMe);

export default router;
