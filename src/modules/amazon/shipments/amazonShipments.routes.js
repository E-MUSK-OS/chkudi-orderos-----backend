import prisma from "../../../config/prisma.js";
import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  getEasyShipTimeSlotsController,
  scheduleEasyShipPackageController,
  getOrderShippingDetailsController,
} from "./amazonShipments.controller.js";

const router = Router();

router.use(verifyJWT);
router.post(["/time-slots", "/schedule"], async (req, res, next) => {
  try {
    const id = req.body?.marketplaceAccountId;
    if (typeof id !== "string" || !req.user?.id || !await prisma.marketplaceAccount.findFirst({
      where: { id, userId: req.user.id, marketplace: { marketplaceCode: "AMAZON" } },
      select: { id: true },
    })) return res.sendStatus(403);
    next();
  } catch (error) { next(error); }
});

// Get available Easy Ship time slots
router.post("/time-slots", getEasyShipTimeSlotsController);

// Schedule Easy Ship package
router.post("/schedule", scheduleEasyShipPackageController);

// Get order shipping details
router.get("/:orderNumber", getOrderShippingDetailsController);

export default router;
