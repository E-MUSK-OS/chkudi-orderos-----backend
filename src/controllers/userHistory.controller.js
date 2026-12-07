import {
  getUserHistoryLogsService,
  getWorkspaceUsersWithHistorySummaryService,
  logUserActivity,
} from "../services/userHistory.service.js";
import { normalizeIpAddress, parseDeviceSummary } from "../middleware/activityLogger.middleware.js";

export const getUserHistoryUsers = async (req, res) => {
  try {
    const { dates, startDate, endDate } = req.query;
    const users = await getWorkspaceUsersWithHistorySummaryService({
      workspaceId: req.workspaceId,
      dates,
      startDate,
      endDate,
    });

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to fetch user summary",
    });
  }
};

export const getUserHistoryLogs = async (req, res) => {
  try {
    const {
      userId,
      dates,
      startDate,
      endDate,
      action,
      module,
      search,
      page,
      pageSize,
    } = req.query;

    const result = await getUserHistoryLogsService({
      workspaceId: req.workspaceId,
      userId,
      dates,
      startDate,
      endDate,
      action,
      module,
      search,
      page,
      pageSize,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to fetch user history",
    });
  }
};

export const trackUserActivity = async (req, res) => {
  try {
    const { action = "VIEW", module = "Dashboard", entityId, entityNo, path, description, details } =
      req.body || {};

    const ipAddress = normalizeIpAddress(req);
    const device = parseDeviceSummary(req.headers["user-agent"]);

    await logUserActivity({
      workspaceId: req.workspaceId,
      userId: req.actualUserId,
      userName: req.user?.fullName || req.user?.username || "User",
      userEmail: req.user?.email || null,
      userRole: req.user?.role || "USER",
      action,
      module,
      entityId: entityId || null,
      entityNo: entityNo || null,
      method: "PAGE_VIEW",
      path: path || null,
      description: description || `${action} ${module}`,
      details: { ...(details || {}), device },
      ipAddress,
      userAgent: req.headers["user-agent"] || null,
    });

    return res.status(200).json({ success: true });
  } catch {
    return res.status(200).json({ success: true });
  }
};
