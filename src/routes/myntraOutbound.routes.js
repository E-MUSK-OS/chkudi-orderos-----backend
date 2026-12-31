import express from "express";
import { verifyMyntraWebhookAuth } from "../middleware/myntraWebhookAuth.middleware.js";
import {
  handleMyntraOutboundDownloadInvoiceService,
  handleMyntraOutboundOrderCreateService,
  handleMyntraOutboundPacketEventService,
  handleMyntraOutboundReturnEventService,
  handleMyntraWebhookService,
} from "../services/myntraOrder.service.js";

const router = express.Router();

router.use("/storefront", verifyMyntraWebhookAuth);
router.use("/failureinventory", verifyMyntraWebhookAuth);

// 1. Download Invoice: {{seller-domain}}/storefront/v4/packet/downloadinvoice/:packetId
//    (Mounted BEFORE /storefront/v4/packet/:packetId/:eventType)
const handleDownloadInvoice = async (req, res, next) => {
  try {
    const { packetId } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const doc = await handleMyntraOutboundDownloadInvoiceService(
      packetId,
      queryUserId
    );
    if (doc?.base64) {
      const buf = Buffer.from(doc.base64, "base64");
      res.setHeader("Content-Type", doc.contentType || "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="invoice_${packetId}.pdf"`
      );
      return res.status(200).send(buf);
    }
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      packetId,
      data: doc,
    });
  } catch (err) {
    return next(err);
  }
};
router.get("/storefront/v4/packet/downloadinvoice/:packetId", handleDownloadInvoice);
router.post("/storefront/v4/packet/downloadinvoice/:packetId", handleDownloadInvoice);

// 2. Packet Events: delivered, lost, shipped
//    {{seller-domain}}/storefront/v4/packet/:packetId/(delivered|lost|shipped)
const handlePacketEvent = (eventType) => async (req, res, next) => {
  try {
    const { packetId } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const payload = { ...(req.body || {}), ...(req.query || {}) };
    const result = await handleMyntraOutboundPacketEventService(
      packetId,
      eventType,
      payload,
      queryUserId
    );
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      message: `Packet ${eventType} processed`,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
};

for (const evt of ["delivered", "lost", "shipped"]) {
  router.get(`/storefront/v4/packet/:packetId/${evt}`, handlePacketEvent(evt));
  router.post(`/storefront/v4/packet/:packetId/${evt}`, handlePacketEvent(evt));
  router.put(`/storefront/v4/packet/:packetId/${evt}`, handlePacketEvent(evt));
}

// 3. Create Order: {{seller-domain}}/storefront/v4/order/:sellerorderId
const handleCreateOrder = async (req, res, next) => {
  try {
    const { sellerorderId } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const payload = { ...(req.body || {}), ...(req.query || {}) };
    const result = await handleMyntraOutboundOrderCreateService(
      sellerorderId,
      payload,
      queryUserId
    );
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      message: "Order received",
      data: result,
    });
  } catch (err) {
    return next(err);
  }
};
router.get("/storefront/v4/order/:sellerorderId", handleCreateOrder);
router.post("/storefront/v4/order/:sellerorderId", handleCreateOrder);

// 4. Update Order: {{seller-domain}}/storefront/v4/order/:sellerorderId/:EventType
//    (unhold, onhold, itemCancellation, repromise, assignmentUpdate, itemBlock, itemNsts, itemXPacked, vfs, etc.)
const EVENT_TYPE_MAP = {
  unhold: "un-hold",
  onhold: "on-hold",
  itemcancellation: "item-cancellation",
  assignmentupdate: "assignment-update",
};

const handleUpdateOrder = async (req, res, next) => {
  try {
    const { sellerorderId, EventType } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const normalizedKey = String(EventType || "").trim().toLowerCase();
    const mappedEvent = EVENT_TYPE_MAP[normalizedKey] || normalizedKey;
    const payload = {
      ...(req.body || {}),
      ...(req.query || {}),
      sellerOrderId: sellerorderId,
    };
    const result = await handleMyntraWebhookService(
      mappedEvent,
      payload,
      queryUserId
    );
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      message: `Order event ${EventType} processed`,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
};
router.get("/storefront/v4/order/:sellerorderId/:EventType", handleUpdateOrder);
router.post("/storefront/v4/order/:sellerorderId/:EventType", handleUpdateOrder);
router.put("/storefront/v4/order/:sellerorderId/:EventType", handleUpdateOrder);

// 5. Failure Inventory Update: {{seller-domain}}/failureinventory/update
router.post("/failureinventory/update", (req, res) => {
  return res.status(200).json({
    success: true,
    statusCode: 1005,
    statusType: "SUCCESS",
    message: "Failure inventory update acknowledged",
    received: req.body || {},
  });
});

// 6. Create Return (RTO cou_... / Customer Return cus_...):
//    {{seller-domain}}/storefront/v4/return/:id
router.post("/storefront/v4/return/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const eventType = String(id || "").startsWith("cou_")
      ? "rto-return"
      : "rtv-return";
    const result = await handleMyntraOutboundReturnEventService(
      id,
      eventType,
      req.body || {},
      queryUserId
    );
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      message: "Return created",
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

// 7. Update Return: {{seller-domain}}/storefront/v4/return/:returnId/update
router.put("/storefront/v4/return/:returnId/update", async (req, res, next) => {
  try {
    const { returnId } = req.params;
    const queryUserId = req.myntraOwner ?? (req.query?.userId ? String(req.query.userId) : null);
    const result = await handleMyntraOutboundReturnEventService(
      returnId,
      "return-update",
      req.body || {},
      queryUserId
    );
    return res.status(200).json({
      success: true,
      statusCode: 1005,
      statusType: "SUCCESS",
      message: "Return updated",
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
