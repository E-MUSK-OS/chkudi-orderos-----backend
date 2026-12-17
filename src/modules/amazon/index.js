import { Router } from "express";

import authRoutes from "./auth/amazonAuth.routes.js";
import publicAmazon from "./auth/publicAmazon.routes.js";
import orderRoutes from "./orders/amazonOrderSync.routes.js";
import inventoryRoutes from "./inventory/amazonInventorySync.routes.js";
import productRoutes from "./products/amazonProductSync.routes.js";
import shipmentRoutes from "./shipments/amazonShipments.routes.js";
import reportRoutes from "./reports/amazonReports.routes.js";
import notificationRoutes from "./notifications/amazonNotifications.routes.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/connect", publicAmazon);
router.use("/orders", orderRoutes);
router.use("/inventory", inventoryRoutes);
router.use("/products", productRoutes);
router.use("/shipments", shipmentRoutes);
router.use("/reports", reportRoutes);
router.use("/notifications", notificationRoutes);

export default router;
