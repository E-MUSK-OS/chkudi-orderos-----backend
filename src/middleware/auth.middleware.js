import { verifyAccessToken } from "../utils/jwt.js";
import { findUserById } from "../repositories/auth.repository.js";
import { findActiveUserSession } from "../repositories/rememberMe.repository.js";
import { STEP_UP_FRESH_MS } from "../config/rememberMe.config.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import { enforceMountedRoutePermission } from "./permission.middleware.js";
import { isDatabaseConnectionError } from "../utils/dbError.js";

export const verifyJWT = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : null;
    const cookieToken = req.cookies?.accessToken || null;
    const token = headerToken || cookieToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access token is required",
      });
    }

    const decoded = verifyAccessToken(token);

    const user = await findUserById(decoded.id);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found",
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Account is inactive",
      });
    }

    if (user.isLocked) {
      return res.status(403).json({
        success: false,
        message: "Your account has been locked by NetuTechno.",
      });
    }

    // Enforce global tokenVersion invalidation (e.g. password reset / logout all)
    if ((user.tokenVersion ?? 1) !== (decoded.tokenVersion ?? 1)) {
      return res.status(401).json({
        success: false,
        message: "Session has been invalidated. Please sign in again.",
      });
    }

    // Verify server-side session when session ID claim is present
    let activeSession = null;
    if (decoded.sid) {
      activeSession = await findActiveUserSession(decoded.sid);
      if (!activeSession || activeSession.userId !== user.id) {
        return res.status(401).json({
          success: false,
          message: "Session expired or revoked. Please sign in again.",
        });
      }
    }

    // Method 1: Middleware-Level Workspace Resolution
    const superAdminId = resolveWorkspaceSuperAdminId(user);
    const originalUserId = user.id;

    req.workspaceId = superAdminId;
    req.userId = superAdminId;
    req.actualUserId = originalUserId;
    req.sessionId = decoded.sid || null;
    req.authMethod = activeSession?.authMethod || decoded.authMethod || "PASSWORD";
    req.userSession = activeSession;

    req.user = {
      ...user,
      id: superAdminId,
      actualId: originalUserId,
      workspaceId: superAdminId,
      superAdminId,
    };

    return enforceMountedRoutePermission(req, res, next);
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return res.status(503).json({
        success: false,
        code: "SERVICE_UNAVAILABLE",
        message: "Service temporarily unavailable. Please check your internet connection.",
      });
    }
    return res.status(401).json({
      success: false,
      message: "Invalid access token",
    });
  }
};

/**
 * Step-up re-authentication guard for sensitive actions when the session originated from Remember Me.
 */
export const requireFreshAuth = (req, res, next) => {
  if (req.authMethod !== "REMEMBER_ME") {
    return next();
  }
  const verifiedAt = req.userSession?.stepUpVerifiedAt
    ? new Date(req.userSession.stepUpVerifiedAt).getTime()
    : 0;
  if (verifiedAt && Date.now() - verifiedAt <= STEP_UP_FRESH_MS) {
    return next();
  }
  return res.status(403).json({
    success: false,
    code: "STEP_UP_REQUIRED",
    message: "Please confirm your password to perform this sensitive action.",
  });
};
