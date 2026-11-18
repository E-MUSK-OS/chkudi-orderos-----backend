import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  getEasyShipTimeSlotsController,
  scheduleEasyShipPackageController,
  getOrderShippingDetailsController,
} from "./amazonShipments.controller.js";

const router = Router();

router.use(verifyJWT);

// Get available Easy Ship time slots
router.post("/time-slots", getEasyShipTimeSlotsController);

// Schedule Easy Ship package
router.post("/schedule", scheduleEasyShipPackageController);

// Get order shipping details
router.get("/:orderNumber", getOrderShippingDetailsController);

export default router;
