import {
  getRememberMeCookieOptions,
  setAuthCookies,
} from "../config/rememberMe.config.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { findUserById } from "../repositories/auth.repository.js";
import {
  approveSuperAdminService,
  createSuperAdminService,
  endSupportSession,
  forceLogoutSuperAdminService,
  getPlatformOverviewService,
  getSuperAdminDetailsService,
  getSupportSessionStatus,
  impersonateSuperAdminService,
  listSuperAdminsService,
  rejectSuperAdminService,
  resetSuperAdminPasswordService,
  sendGlobalAnnouncementService,
  updateSuperAdminPlanService,
  updateSuperAdminStatusService,
} from "../services/masterAdmin.service.js";

export const getPlatformOverviewController = async (req, res, next) => {
  try {
    const data = await getPlatformOverviewService();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const listSuperAdminsController = async (req, res, next) => {
  try {
    const { search = "", status = "", plan = "", page = 1, limit = 20 } = req.query;
    const data = await listSuperAdminsService({
      search: String(search),
      status: String(status),
      plan: String(plan),
      page: Number(page) || 1,
      limit: Number(limit) || 20,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createSuperAdminController = async (req, res, next) => {
  try {
    const created = await createSuperAdminService(req.body);
    res.status(201).json({
      success: true,
      message: "SuperAdmin created successfully.",
      data: created,
    });
  } catch (err) {
    next(err);
  }
};

export const getSuperAdminDetailsController = async (req, res, next) => {
  try {
    const data = await getSuperAdminDetailsService(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateSuperAdminStatusController = async (req, res, next) => {
  try {
    const updated = await updateSuperAdminStatusService(req.params.id, req.body);
    res.json({
      success: true,
      message: "SuperAdmin status updated.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSuperAdminPlanController = async (req, res, next) => {
  try {
    const updated = await updateSuperAdminPlanService(req.params.id, req.body);
    res.json({
      success: true,
      message: "SuperAdmin plan and permissions updated.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const resetSuperAdminPasswordController = async (req, res, next) => {
  try {
    await resetSuperAdminPasswordService(req.params.id, req.body?.newPassword);
    res.json({
      success: true,
      message: "Password reset successfully.",
    });
  } catch (err) {
    next(err);
  }
};

export const forceLogoutSuperAdminController = async (req, res, next) => {
  try {
    await forceLogoutSuperAdminService(req.params.id);
    res.json({
      success: true,
      message: "All active sessions revoked.",
    });
  } catch (err) {
    next(err);
  }
};

export const impersonateSuperAdminController = async (req, res, next) => {
  try {
    const data = await impersonateSuperAdminService(req.user, req.params.id);
    const currentMasterToken =
      req.cookies?.accessToken ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : null);

    if (currentMasterToken) {
      res.cookie(
        "masterAdminBackupToken",
        currentMasterToken,
        getRememberMeCookieOptions(req, 4 * 60 * 60 * 1000)
      );
    }

    setAuthCookies(req, res, { accessToken: data.accessToken });
    res.setHeader("Cache-Control", "no-store, private");

    res.json({
      success: true,
      message: "Support session started.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const exitImpersonationController = async (req, res, next) => {
  try {
    const backupToken = req.cookies?.masterAdminBackupToken;
    if (!backupToken) {
      return res.status(400).json({
        success: false,
        message: "No active Master Admin support session found.",
      });
    }

    const decoded = verifyAccessToken(backupToken);
    const masterUser = await findUserById(decoded.id);
    if (!masterUser || masterUser.role !== "MASTER_ADMIN" || !masterUser.isActive) {
      return res.status(403).json({
        success: false,
        message: "Invalid Master Admin backup session.",
      });
    }

    const currentAccessToken = req.cookies?.accessToken;
    if (currentAccessToken) {
      try {
        const currentDecoded = verifyAccessToken(currentAccessToken);
        if (currentDecoded?.isImpersonation && currentDecoded?.id) {
          endSupportSession(currentDecoded.id);
        }
      } catch {}
    }

    setAuthCookies(req, res, { accessToken: backupToken });
    const clearOpts = getRememberMeCookieOptions(req, 0);
    res.clearCookie("masterAdminBackupToken", { ...clearOpts, expires: new Date(0) });
    res.setHeader("Cache-Control", "no-store, private");

    res.json({
      success: true,
      message: "Returned to Master Admin.",
      data: {
        user: {
          id: masterUser.id,
          fullName: masterUser.fullName,
          email: masterUser.email,
          username: masterUser.username,
          role: masterUser.role,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

export const sendGlobalAnnouncementController = async (req, res, next) => {
  try {
    const result = await sendGlobalAnnouncementService(req.user, req.body);
    res.json({
      success: true,
      message: `Announcement sent to ${result.sentCount} SuperAdmin(s).`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const approveSuperAdminController = async (req, res, next) => {
  try {
    const updated = await approveSuperAdminService(req.params.id);
    res.json({
      success: true,
      message: "SuperAdmin approved and notification email sent.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const getSupportStatusController = async (req, res, next) => {
  try {
    const status = getSupportSessionStatus(req.user?.id || req.workspaceId);
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
};

export const rejectSuperAdminController = async (req, res, next) => {
  try {
    const updated = await rejectSuperAdminService(req.params.id);
    res.json({
      success: true,
      message: "SuperAdmin signup rejected.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};
