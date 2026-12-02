import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import {
  createProductTaxClassController,
  createServiceTdsController,
  deleteProductTaxClassController,
  deleteServiceTdsController,
  getNextProductTaxClassCodeController,
  getNextServiceTdsCodeController,
  getProductTaxClassesController,
  getServiceTdsController,
  updateProductTaxClassController,
  updateServiceTdsController,
} from "../controllers/taxClass.controller.js";

const router = Router();
const PRODUCT_RESOURCE_ID = "settings/tax-class/product-tax-class";
const SERVICE_RESOURCE_ID = "settings/tax-class/services-tds";

router.use(verifyJWT);

// Product Tax Class
router.get(
  "/product/next-code",
  requirePermission(PRODUCT_RESOURCE_ID, "read"),
  getNextProductTaxClassCodeController
);
router
  .route("/product")
  .get(requirePermission(PRODUCT_RESOURCE_ID, "read"), getProductTaxClassesController)
  .post(requirePermission(PRODUCT_RESOURCE_ID, "create"), createProductTaxClassController);
router
  .route("/product/:id")
  .put(requirePermission(PRODUCT_RESOURCE_ID, "update"), updateProductTaxClassController)
  .delete(requirePermission(PRODUCT_RESOURCE_ID, "delete"), deleteProductTaxClassController);

// Services & TDS
router.get(
  "/service-tds/next-code",
  requirePermission(SERVICE_RESOURCE_ID, "read"),
  getNextServiceTdsCodeController
);
router
  .route("/service-tds")
  .get(requirePermission(SERVICE_RESOURCE_ID, "read"), getServiceTdsController)
  .post(requirePermission(SERVICE_RESOURCE_ID, "create"), createServiceTdsController);
router
  .route("/service-tds/:id")
  .put(requirePermission(SERVICE_RESOURCE_ID, "update"), updateServiceTdsController)
  .delete(requirePermission(SERVICE_RESOURCE_ID, "delete"), deleteServiceTdsController);

export default router;
