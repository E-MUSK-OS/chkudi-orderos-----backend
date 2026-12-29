import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requireMasterAdmin } from "../middleware/masterAdmin.middleware.js";
import {
  approveSuperAdminController,
  createSuperAdminController,
  exitImpersonationController,
  forceLogoutSuperAdminController,
  getPlatformOverviewController,
  getSuperAdminDetailsController,
  getSupportStatusController,
  impersonateSuperAdminController,
  listSuperAdminsController,
  rejectSuperAdminController,
  resetSuperAdminPasswordController,
  sendGlobalAnnouncementController,
  updateSuperAdminPlanController,
  updateSuperAdminStatusController,
} from "../controllers/masterAdmin.controller.js";

const router = Router();

router.post("/exit-impersonation", exitImpersonationController);
router.get("/support-status", verifyJWT, getSupportStatusController);

router.use(verifyJWT, requireMasterAdmin);

router.get("/overview", getPlatformOverviewController);
router.get("/superadmins", listSuperAdminsController);
router.post("/superadmins", createSuperAdminController);
router.get("/superadmins/:id", getSuperAdminDetailsController);
router.patch("/superadmins/:id/status", updateSuperAdminStatusController);
router.patch("/superadmins/:id/plan", updateSuperAdminPlanController);
router.post("/superadmins/:id/reset-password", resetSuperAdminPasswordController);
router.post("/superadmins/:id/force-logout", forceLogoutSuperAdminController);
router.post("/superadmins/:id/impersonate", impersonateSuperAdminController);
router.post("/superadmins/:id/approve", approveSuperAdminController);
router.post("/superadmins/:id/reject", rejectSuperAdminController);
router.post("/announcements", sendGlobalAnnouncementController);

export default router;
