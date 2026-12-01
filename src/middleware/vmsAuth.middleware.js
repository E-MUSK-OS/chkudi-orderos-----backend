import { verifyAccessToken } from "../utils/jwt.js";
import { findUserById } from "../repositories/auth.repository.js";
import { findOperatorById } from "../repositories/operatorAuth.repository.js";
import { findActiveUserSession } from "../repositories/rememberMe.repository.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";

/**
 * Unified authentication middleware for VMS endpoints.
 * Supports both standard User JWT tokens (Admin, via Bearer header or HttpOnly cookie) and Operator JWT tokens.
 */
export const verifyVmsAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : null;
    const cookieToken =
      req.cookies?.accessToken || req.cookies?.operatorAccessToken || null;
    const token = headerToken || cookieToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
    }

    const decoded = verifyAccessToken(token);

    if (decoded.type === "operator") {
      const operator = await findOperatorById(decoded.id);

      if (!operator) {
        return res.status(401).json({
          success: false,
          message: "Operator not found.",
        });
      }

      if (!operator.isActive) {
        return res.status(403).json({
          success: false,
          message: "Operator account is inactive.",
        });
      }

      if (operator.user && !operator.user.isActive) {
        return res.status(403).json({
          success: false,
          message: "Admin account is inactive.",
        });
      }

      const operatorWorkspaceId = resolveWorkspaceSuperAdminId(operator.user) || operator.userId;

      req.operator = operator;
      req.workspaceId = operatorWorkspaceId;
      req.userId = operatorWorkspaceId;
      req.actualUserId = operator.id;
      req.user = operator.user
        ? {
            ...operator.user,
            id: operatorWorkspaceId,
            actualId: operator.user.id,
            workspaceId: operatorWorkspaceId,
            superAdminId: operatorWorkspaceId,
          }
        : null;

      return next();
    }

    // Standard User / Admin token
    const user = await findUserById(decoded.id);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found.",
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Account is inactive.",
      });
    }

    if (user.isLocked) {
      return res.status(403).json({
        success: false,
        message: "Your account has been locked.",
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

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
  }
};
