import {
  acceptMyntraOrderService,
  cancelMyntraOrderItemsService,
  fetchMyntraDocumentsService,
  fetchMyntraOrderByIdService,
  fetchMyntraOrderByPacketIdService,
  getMyntraInvoiceDetailsService,
  getMyntraPacketDocumentService,
  handleMyntraWebhookService,
  listMyntraOrdersService,
  overrideMyntraDiscountService,
  processMyntraPickingService,
  readyToDispatchMyntraOrderService,
  readyToShipMyntraTrackingService,
  registerMyntraFailureInventoryCallbackService,
  rejectMyntraOrderService,
  searchMyntraInventoryService,
  triggerMyntraMockOrderEventService,
  triggerMyntraMockOrderService,
  triggerMyntraMockPacketEventService,
  triggerMyntraMockReturnService,
  updateMyntraExpiryService,
  updateMyntraInventoryService,
  updateMyntraMockReturnService,
  updateMyntraOrdersStatusService,
  upsertMyntraSkusService,
  upsertMyntraWarehouseSkusService,
} from "../services/myntraOrder.service.js";

export const listMyntraOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { search, status, sellerOrderId, page, limit } = req.query;
    const result = await listMyntraOrdersService(userId, {
      search,
      status,
      sellerOrderId,
      page,
      limit,
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

export const fetchMyntraOrderByIdController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { sellerOrderId, marketplaceAccountId } = req.body || {};
    const order = await fetchMyntraOrderByIdService(
      userId,
      sellerOrderId,
      marketplaceAccountId || null
    );
    return res.status(200).json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
};

export const fetchMyntraOrderByPacketIdController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { packetId, marketplaceAccountId } = req.body || {};
    const order = await fetchMyntraOrderByPacketIdService(
      userId,
      packetId,
      marketplaceAccountId || null
    );
    return res.status(200).json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
};

export const triggerMyntraMockOrderController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const {
      skus,
      warehouse,
      webhookUrl,
      webhookHeaders,
      processingTime,
      marketplaceAccountId,
      tagLoopRequired,
    } = req.body || {};

    const result = await triggerMyntraMockOrderService(userId, {
      skus,
      warehouse,
      webhookUrl,
      webhookHeaders,
      processingTime,
      marketplaceAccountId,
      tagLoopRequired,
    });

    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

export const receiveMyntraWebhookController = (eventType) => {
  return async (req, res, next) => {
    try {
      const configuredKey = process.env.MYNTRA_WEBHOOK_API_KEY;
      if (configuredKey) {
        const providedKey = String(req.headers["x-api-key"] || "");
        if (providedKey !== configuredKey) {
          return res.status(401).json({
            success: false,
            message: "Invalid x-api-key for Myntra webhook.",
          });
        }
      }

      const queryUserId = req.query?.userId ? String(req.query.userId) : null;
      const result = await handleMyntraWebhookService(
        eventType,
        req.body || {},
        queryUserId
      );

      return res.status(200).json({
        success: true,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  };
};

export const acceptMyntraOrderController = async (req, res, next) => {
  try {
    const data = await acceptMyntraOrderService(req.user.id, {
      sellerOrderId: req.params.sellerOrderId,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const rejectMyntraOrderController = async (req, res, next) => {
  try {
    const data = await rejectMyntraOrderService(req.user.id, {
      sellerOrderId: req.params.sellerOrderId,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const readyToDispatchMyntraOrderController = async (req, res, next) => {
  try {
    const data = await readyToDispatchMyntraOrderService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const readyToShipMyntraTrackingController = async (req, res, next) => {
  try {
    const data = await readyToShipMyntraTrackingService(req.user.id, {
      trackingNumber: req.params.trackingNumber,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getMyntraInvoiceDetailsController = async (req, res, next) => {
  try {
    const data = await getMyntraInvoiceDetailsService(req.user.id, {
      packetId: req.params.packetId,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getMyntraPacketDocumentController = async (req, res, next) => {
  try {
    const data = await getMyntraPacketDocumentService(req.user.id, {
      packetId: req.params.packetId,
      docType: req.query?.type === "shippingLabel" ? "shippingLabel" : "invoice",
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const cancelMyntraOrderItemsController = async (req, res, next) => {
  try {
    const data = await cancelMyntraOrderItemsService(req.user.id, {
      sellerOrderId: req.params.sellerOrderId,
      items: Array.isArray(req.body) ? req.body : req.body?.items || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const searchMyntraInventoryController = async (req, res, next) => {
  try {
    const data = await searchMyntraInventoryService(req.user.id, {
      skus: Array.isArray(req.body) ? req.body : req.body?.skus || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateMyntraInventoryController = async (req, res, next) => {
  try {
    const data = await updateMyntraInventoryService(req.user.id, {
      entries: Array.isArray(req.body) ? req.body : req.body?.entries || [],
      isAsync: Boolean(req.query?.async === "true"),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const registerMyntraFailureInventoryController = async (req, res, next) => {
  try {
    const data = await registerMyntraFailureInventoryCallbackService(
      req.user.id,
      req.body || {}
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const overrideMyntraDiscountController = async (req, res, next) => {
  try {
    const data = await overrideMyntraDiscountService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateMyntraExpiryController = async (req, res, next) => {
  try {
    const data = await updateMyntraExpiryService(req.user.id, {
      entries: Array.isArray(req.body) ? req.body : req.body?.entries || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const upsertMyntraSkusController = async (req, res, next) => {
  try {
    const data = await upsertMyntraSkusService(req.user.id, {
      skus: Array.isArray(req.body) ? req.body : req.body?.skus || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const upsertMyntraWarehouseSkusController = async (req, res, next) => {
  try {
    const data = await upsertMyntraWarehouseSkusService(req.user.id, {
      warehouses: Array.isArray(req.body) ? req.body : req.body?.warehouses || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const triggerMyntraMockPacketEventController = async (req, res, next) => {
  try {
    const data = await triggerMyntraMockPacketEventService(req.user.id, {
      packetId: req.params.packetId,
      action: req.params.action,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const triggerMyntraMockOrderEventController = async (req, res, next) => {
  try {
    const data = await triggerMyntraMockOrderEventService(req.user.id, {
      sellerOrderId: req.params.sellerOrderId,
      action: req.params.action,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const triggerMyntraMockReturnController = async (req, res, next) => {
  try {
    const data = await triggerMyntraMockReturnService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateMyntraMockReturnController = async (req, res, next) => {
  try {
    const data = await updateMyntraMockReturnService(req.user.id, {
      returnKey: req.params.returnKey,
      ...(req.body || {}),
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateMyntraOrdersStatusController = async (req, res, next) => {
  try {
    const data = await updateMyntraOrdersStatusService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const processMyntraPickingController = async (req, res, next) => {
  try {
    const data = await processMyntraPickingService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const fetchMyntraDocumentsController = async (req, res, next) => {
  try {
    const data = await fetchMyntraDocumentsService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
