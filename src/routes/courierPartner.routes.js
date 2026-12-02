import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  createCourierPartnerController,
  deleteCourierPartnerController,
  getCourierPartner,
  getCourierPartners,
  getNextCode,
  getTrackingNumbersController,
  updateCourierPartnerController,
  uploadTrackingNumbersController,
} from "../controllers/courierPartner.controller.js";

const router = Router();
const RESOURCE_ID = "settings/courier-partner";

router.use(verifyJWT);

router.get("/next-code", requirePermission(RESOURCE_ID, "read"), getNextCode);

router
  .route("/")
  .get(requirePermission(RESOURCE_ID, "read"), getCourierPartners)
  .post(requirePermission(RESOURCE_ID, "create"), createCourierPartnerController);

router
  .route("/:id")
  .get(requirePermission(RESOURCE_ID, "read"), getCourierPartner)
  .put(requirePermission(RESOURCE_ID, "update"), updateCourierPartnerController)
  .delete(requirePermission(RESOURCE_ID, "delete"), deleteCourierPartnerController);

router
  .route("/:id/tracking-numbers")
  .get(requirePermission(RESOURCE_ID, "read"), getTrackingNumbersController)
  .post(
    requirePermission(RESOURCE_ID, "update"),
    excelUpload.single("file"),
    uploadTrackingNumbersController
  );

export default router;
