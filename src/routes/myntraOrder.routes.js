import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  acceptMyntraOrderController,
  cancelMyntraOrderItemsController,
  fetchMyntraDocumentsController,
  fetchMyntraOrderByIdController,
  fetchMyntraOrderByPacketIdController,
  getMyntraInvoiceDetailsController,
  getMyntraPacketDocumentController,
  listMyntraOrdersController,
  overrideMyntraDiscountController,
  processMyntraPickingController,
  readyToDispatchMyntraOrderController,
  readyToShipMyntraTrackingController,
  receiveMyntraWebhookController,
  registerMyntraFailureInventoryController,
  rejectMyntraOrderController,
  searchMyntraInventoryController,
  triggerMyntraMockOrderController,
  triggerMyntraMockOrderEventController,
  triggerMyntraMockPacketEventController,
  triggerMyntraMockReturnController,
  updateMyntraExpiryController,
  updateMyntraInventoryController,
  updateMyntraMockReturnController,
  updateMyntraOrdersStatusController,
  upsertMyntraSkusController,
  upsertMyntraWarehouseSkusController,
} from "../controllers/myntraOrder.controller.js";

const router = Router();

// Authenticated Myntra Order management routes
router.get("/", verifyJWT, listMyntraOrdersController);
router.patch("/status", verifyJWT, updateMyntraOrdersStatusController);
router.post("/process-picking", verifyJWT, processMyntraPickingController);
router.post("/fetch-documents", verifyJWT, fetchMyntraDocumentsController);
router.post("/fetch-by-id", verifyJWT, fetchMyntraOrderByIdController);
router.post("/fetch-by-packet", verifyJWT, fetchMyntraOrderByPacketIdController);
router.post("/mock-order", verifyJWT, triggerMyntraMockOrderController);

// Myntra PPMP Partner Fulfillment & Inventory APIs
router.put("/partner/order/:sellerOrderId/accept", verifyJWT, acceptMyntraOrderController);
router.put("/partner/order/:sellerOrderId/reject", verifyJWT, rejectMyntraOrderController);
router.put("/partner/order/readyToDispatch", verifyJWT, readyToDispatchMyntraOrderController);
router.put("/partner/trackingNumber/:trackingNumber/readyToShip", verifyJWT, readyToShipMyntraTrackingController);
router.put("/partner/order/:sellerOrderId/cancelItems", verifyJWT, cancelMyntraOrderItemsController);
router.get("/partner/packet/:packetId/invoice-details", verifyJWT, getMyntraInvoiceDetailsController);
router.get("/partner/packet/:packetId/document", verifyJWT, getMyntraPacketDocumentController);
router.post("/partner/inventory/search", verifyJWT, searchMyntraInventoryController);
router.put("/partner/inventory/update", verifyJWT, updateMyntraInventoryController);
router.post("/partner/failure-inventory/update", verifyJWT, registerMyntraFailureInventoryController);
router.put("/partner/discount/override", verifyJWT, overrideMyntraDiscountController);
router.put("/partner/expiry/update", verifyJWT, updateMyntraExpiryController);
router.put("/partner/sku", verifyJWT, upsertMyntraSkusController);
router.put("/partner/warehouse", verifyJWT, upsertMyntraWarehouseSkusController);

// Myntra Mock Testing Lifecycle & Return Routes
router.put("/mock/packet/:packetId/:action", verifyJWT, triggerMyntraMockPacketEventController);
router.put("/mock/order/:sellerOrderId/:action", verifyJWT, triggerMyntraMockOrderEventController);
router.post("/mock/return", verifyJWT, triggerMyntraMockReturnController);
router.put("/mock/return/:returnKey/update", verifyJWT, updateMyntraMockReturnController);

// Outbound Webhook endpoints (to share with Myntra PPMP)
const OUTBOUND_WEBHOOK_EVENTS = [
  "order-create",
  "shipped",
  "delivered",
  "lost",
  "item-cancellation",
  "on-hold",
  "un-hold",
  "assignment-update",
  "rto-return",
  "rtv-return",
  "failure-inventory",
];

for (const eventType of OUTBOUND_WEBHOOK_EVENTS) {
  router.post(`/webhooks/${eventType}`, receiveMyntraWebhookController(eventType));
}

export default router;
