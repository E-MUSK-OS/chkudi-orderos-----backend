import {
  getSpApiTimeSlots,
  createSpApiScheduledPackage,
} from "./spApiEasyShip.service.js";
import { getOrderShippingDetails } from "./spApiShippingDocs.service.js";

/**
 * POST /api/v1/amazon/shipments/time-slots
 * Get pickup time slots for an order.
 */
export async function getEasyShipTimeSlotsController(req, res, next) {
  try {
    const { marketplaceAccountId, amazonOrderId, marketplaceId, packageDimensions, packageWeight } = req.body;

    if (!marketplaceAccountId || !amazonOrderId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId and amazonOrderId are required.",
      });
    }

    const slots = await getSpApiTimeSlots({
      marketplaceAccountId,
      amazonOrderId,
      marketplaceId,
      packageDimensions,
      packageWeight,
    });

    return res.status(200).json({
      success: true,
      data: slots,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/amazon/shipments/schedule
 * Schedule package pickup with Easy Ship.
 */
export async function scheduleEasyShipPackageController(req, res, next) {
  try {
    const { marketplaceAccountId, amazonOrderId, marketplaceId, packageDetails } = req.body;

    if (!marketplaceAccountId || !amazonOrderId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId and amazonOrderId are required.",
      });
    }

    const result = await createSpApiScheduledPackage({
      marketplaceAccountId,
      amazonOrderId,
      marketplaceId,
      packageDetails,
    });

    return res.status(200).json({
      success: true,
      message: "Easy Ship package scheduled successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/shipments/:orderNumber
 * Get shipping and tracking details for an order.
 */
export async function getOrderShippingDetailsController(req, res, next) {
  try {
    const userId = req.user.id;
    const { orderNumber } = req.params;
    const { marketplaceAccountId } = req.query;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId query parameter is required.",
      });
    }

    const result = await getOrderShippingDetails({
      marketplaceAccountId,
      userId,
      orderNumber,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
