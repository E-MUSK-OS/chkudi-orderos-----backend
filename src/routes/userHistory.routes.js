import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getUserHistoryLogs,
  getUserHistoryUsers,
  trackUserActivity,
} from "../controllers/userHistory.controller.js";

const router = Router();

const requireAdminOrSuperAdmin = (req, res, next) => {
  const role = req.user?.role;
  if (role !== "SUPERADMIN" && role !== "ADMIN") {
    return res.status(403).json({
      success: false,
      message: "Access denied. Only SuperAdmin and Admin can view User History.",
    });
  }
  next();
};

// Track page views / exports / prints for any authenticated user (USER, ADMIN, SUPERADMIN)
router.post("/track", verifyJWT, trackUserActivity);

// View User History (strictly SUPERADMIN & ADMIN only)
router.get("/users", verifyJWT, requireAdminOrSuperAdmin, getUserHistoryUsers);
router.get("/", verifyJWT, requireAdminOrSuperAdmin, getUserHistoryLogs);

export default router;
