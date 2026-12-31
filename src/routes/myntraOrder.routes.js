import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { verifyMyntraWebhookAuth } from "../middleware/myntraWebhookAuth.middleware.js";
import {
  applyMyntraDiscountController,
  deleteMyntraDiscountController,
  listMyntraDiscountsController,
  resyncMyntraDiscountController,
} from "../controllers/myntraDiscount.controller.js";
import {
  acceptMyntraOrderController,
  cancelMyntraOrderItemsController,
  downloadMyntraCreditNoteController,
  fetchMyntraDocumentsController,
  fetchMyntraOrderByIdController,
  fetchMyntraOrderByPacketIdController,
  fetchMyntraPaymentReportController,
  fetchMyntraStoreJobStatusController,
  fetchMyntraStoreWhStatusController,
  getMyntraInvoiceDetailsController,
  getMyntraOrderListController,
  getMyntraPacketCreditNoteDetailsController,
  getMyntraPacketDocumentController,
  getMyntraPaymentHistoryController,
  getMyntraReturnCreditNoteDetailsController,
  getMyntraSellerOtpController,
  listMyntraOrdersController,
  overrideMyntraDiscountController,
  processMyntraPickingController,
  myntraDispatchPacketsController,
  readyToDispatchMyntraOrderController,
  readyToShipMyntraTrackingController,
  receiveMyntraWebhookController,
  registerMyntraFailureInventoryController,
  rejectMyntraOrderController,
  searchMyntraInventoryController,
  searchMyntraReturnReconController,
  triggerMyntraMockOrderController,
  triggerMyntraMockOrderEventController,
  triggerMyntraMockPacketEventController,
  triggerMyntraMockReturnController,
  updateMyntraDiscountLegacyController,
  updateMyntraExpiryController,
  updateMyntraInventoryController,
  updateMyntraMockReturnController,
  updateMyntraOrderAssignmentController,
  updateMyntraOrderEventController,
  updateMyntraOrdersStatusController,
  updateMyntraStoreStatusController,
  uploadMyntraCreditNoteController,
  upsertMyntraSkusController,
  upsertMyntraWarehouseSkusController,
} from "../controllers/myntraOrder.controller.js";

const router = Router();
const partnerRouter = Router();

// Authenticated Myntra Order management routes
router.get("/", verifyJWT, listMyntraOrdersController);
router.patch("/status", verifyJWT, updateMyntraOrdersStatusController);
router.post("/process-picking", verifyJWT, processMyntraPickingController);
router.post("/dispatch-packets", verifyJWT, myntraDispatchPacketsController);
router.post("/fetch-documents", verifyJWT, fetchMyntraDocumentsController);
router.post("/fetch-by-id", verifyJWT, fetchMyntraOrderByIdController);
router.post("/fetch-by-packet", verifyJWT, fetchMyntraOrderByPacketIdController);
router.post("/mock-order", verifyJWT, triggerMyntraMockOrderController);

// Myntra PPMP Partner v4 Fulfillment, Inventory, Discount, Returns, Stores, Reports & OTP APIs
partnerRouter.get("/order/getOrderList", verifyJWT, getMyntraOrderListController);
partnerRouter.get("/order/:sellerOrderId", verifyJWT, (req, res, next) => {
  req.body = { ...(req.body || {}), sellerOrderId: req.params.sellerOrderId };
  return fetchMyntraOrderByIdController(req, res, next);
});
partnerRouter.put("/order/readyToDispatch", verifyJWT, readyToDispatchMyntraOrderController);
partnerRouter.put("/order/:sellerOrderId/accept", verifyJWT, acceptMyntraOrderController);
partnerRouter.put("/order/:sellerOrderId/reject", verifyJWT, rejectMyntraOrderController);
partnerRouter.put("/order/:sellerOrderId/cancelItems", verifyJWT, cancelMyntraOrderItemsController);
partnerRouter.put("/order/:sellerOrderId/assignmentUpdate", verifyJWT, updateMyntraOrderAssignmentController);
partnerRouter.put("/order/:sellerOrderId/:eventType", verifyJWT, updateMyntraOrderEventController);

partnerRouter.put("/trackingNumber/:trackingNumber/readyToShip", verifyJWT, readyToShipMyntraTrackingController);

partnerRouter.get("/packet/:packetId", verifyJWT, (req, res, next) => {
  req.body = { ...(req.body || {}), packetId: req.params.packetId };
  return fetchMyntraOrderByPacketIdController(req, res, next);
});
partnerRouter.get("/packet/:packetId/invoice-details", verifyJWT, getMyntraInvoiceDetailsController);
partnerRouter.get("/packet/:packetId/getInvoiceDetails", verifyJWT, getMyntraInvoiceDetailsController);
partnerRouter.get("/packet/:packetId/document", verifyJWT, getMyntraPacketDocumentController);
partnerRouter.get("/packet/:packetId/getDocument", verifyJWT, (req, res, next) => {
  res.locals.documentType = req.query?.type || "invoice";
  return getMyntraPacketDocumentController(req, res, next);
});
partnerRouter.get("/packet/:packetId/shippingLabel", verifyJWT, (req, res, next) => {
  res.locals.documentType = "shippingLabel";
  return getMyntraPacketDocumentController(req, res, next);
});
partnerRouter.get("/packet/:packetId/creditNoteDetails", verifyJWT, getMyntraPacketCreditNoteDetailsController);

partnerRouter.post("/inventory/search", verifyJWT, searchMyntraInventoryController);
partnerRouter.put("/inventory/update", verifyJWT, updateMyntraInventoryController);
partnerRouter.put("/inventory/async/update", verifyJWT, (req, res, next) => {
  req.body = { ...(req.body || {}), isAsync: true };
  return updateMyntraInventoryController(req, res, next);
});
partnerRouter.post("/failure-inventory/update", verifyJWT, registerMyntraFailureInventoryController);

partnerRouter.put("/discount/override", verifyJWT, overrideMyntraDiscountController);
partnerRouter.put("/discount/update", verifyJWT, updateMyntraDiscountLegacyController);
partnerRouter.put("/expiry/update", verifyJWT, updateMyntraExpiryController);
partnerRouter.put("/sku", verifyJWT, upsertMyntraSkusController);
partnerRouter.put("/warehouse", verifyJWT, upsertMyntraWarehouseSkusController);

// Returns & Credit Notes
partnerRouter.post("/returns/creditNote/upload", verifyJWT, uploadMyntraCreditNoteController);
partnerRouter.post("/returns/creditNote/download", verifyJWT, downloadMyntraCreditNoteController);
partnerRouter.post("/returns/returnRecon", verifyJWT, searchMyntraReturnReconController);
partnerRouter.get("/returns/:returnId/creditNoteDetails", verifyJWT, getMyntraReturnCreditNoteDetailsController(true));
partnerRouter.get("/return/:returnId/creditNoteDetails", verifyJWT, getMyntraReturnCreditNoteDetailsController(false));

// Stores Status
partnerRouter.post("/stores/update_status", verifyJWT, updateMyntraStoreStatusController);
partnerRouter.post("/stores/fetch_status", verifyJWT, fetchMyntraStoreJobStatusController("v4"));
partnerRouter.get("/stores/fetch_wh_status", verifyJWT, fetchMyntraStoreWhStatusController("v4"));

// Payments & Reports
partnerRouter.post("/payments/report/:reportType", verifyJWT, fetchMyntraPaymentReportController(false));
partnerRouter.post("/payments/reports/:reportType", verifyJWT, fetchMyntraPaymentReportController(true));
partnerRouter.get("/payments/history/:paymentMethod", verifyJWT, getMyntraPaymentHistoryController);

// Seller OTP
partnerRouter.get("/otp/store/:storeCode", verifyJWT, getMyntraSellerOtpController);

// Mount exact Myntra v4 path (/partner/v4/...) as well as /partner/...
router.use("/partner/v4", partnerRouter);
router.post("/partner/v3/stores/fetch_status", verifyJWT, fetchMyntraStoreJobStatusController("v3"));
router.get("/partner/v3/stores/fetch_status", verifyJWT, fetchMyntraStoreWhStatusController("v3"));
router.use("/partner", partnerRouter);

// Myntra Mock Testing Lifecycle & Return Routes
router.post("/failureinventory/update", verifyJWT, registerMyntraFailureInventoryController);
router.put("/sku", verifyJWT, upsertMyntraSkusController);
router.put("/warehouse", verifyJWT, upsertMyntraWarehouseSkusController);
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
  router.post(`/webhooks/${eventType}`, verifyMyntraWebhookAuth, receiveMyntraWebhookController(eventType));
}

// Myntra Discount Management (DB + /partner/v4/discount/override)
router.get("/discounts", verifyJWT, listMyntraDiscountsController);
router.post("/discounts", verifyJWT, applyMyntraDiscountController);
router.post("/discounts/:id/resync", verifyJWT, resyncMyntraDiscountController);
router.delete("/discounts/:id", verifyJWT, deleteMyntraDiscountController);

export default router;
