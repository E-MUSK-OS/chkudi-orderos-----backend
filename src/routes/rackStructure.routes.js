import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  bulkDeleteRackStructuresController,
  createRackStructureController,
  deleteRackStructureController,
  downloadBlankRackTemplateController,
  getNextRackStructureCodeController,
  getRackStructuresController,
  importRackStructuresExcelController,
  updateRackStructureController,
} from "../controllers/rackStructure.controller.js";

const router = Router();
const RESOURCE_ID = "settings/manage-product/rack-structure";

router.use(verifyJWT);

router.get(
  "/next-code",
  requirePermission(RESOURCE_ID, "read"),
  getNextRackStructureCodeController
);

router.get(
  "/blank-template",
  requirePermission(RESOURCE_ID, "read"),
  downloadBlankRackTemplateController
);

router.post(
  "/import-excel",
  requirePermission(RESOURCE_ID, "create"),
  excelUpload.single("file"),
  importRackStructuresExcelController
);

router.post(
  "/bulk-delete",
  requirePermission(RESOURCE_ID, "delete"),
  bulkDeleteRackStructuresController
);

router
  .route("/")
  .get(requirePermission(RESOURCE_ID, "read"), getRackStructuresController)
  .post(requirePermission(RESOURCE_ID, "create"), createRackStructureController);

router
  .route("/:id")
  .put(requirePermission(RESOURCE_ID, "update"), updateRackStructureController)
  .delete(requirePermission(RESOURCE_ID, "delete"), deleteRackStructureController);

export default router;
