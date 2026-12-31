# Myntra V4 fulfillment rollout

## Behavior

The former PICKING handler used AP eligibility for every seller and sent Accept even for PPMP. It also selected the most recently updated connection. Order listing could turn WP into a local picklist without a validated picking request.

- [PPMP V4, section 7](https://mmip.myntrainfo.com/documentation/myntra-ppmp-api-v4) describes line-level RTD without an Accept step. A fresh WP order can enter local PICKING.
- [Omni V4, section 7](https://mmip.myntrainfo.com/documentation/myntra-omni-api-v4) describes line-level Accept and Reject before RTD. Only AP lines go to Accept. A second GET must confirm the complete order is ready. WP lines skip Accept.
- [Myntra Seller API V4 examples](https://documenter.getpostman.com/view/34879541/2sA3JNbLQG) specify WP for RTD, line-level tagLoopId and invoice data, a packet and tracking number on success, packet-based invoice and label PDFs, and tracking-based Ready to Ship. The guides describe shipped and delivered as separate packet events. The existing In Transit tab includes Ready to Ship and does not prove carrier pickup.

The application stores one packet and picklist per seller order. Although Myntra supports partial RTD, a mixed or incomplete order is blocked as a unit. Other eligible orders in the request can succeed. Check failures and picklistAssignments in the PATCH result. Retrying a successful PICKING request validates again and reuses its picklist. DISPATCH is an internal checkpoint after RTD. Use process-picking for dispatch. Direct PATCH to DISPATCH is rejected.

## Deployment checklist

1. Isolate the files below from unrelated local edits. In marketplaceAccount.service.js include only the Myntra logging changes. No new production dependency, schema change or migration is required. Confirm the existing Myntra orders and picklists migrations are applied.
2. Test using Node 26 as used locally. In backend run `node --test --test-force-exit "test/**/*.test.js"`. The isolated Prisma test uses the workspace's development packages @electric-sql/pglite and @electric-sql/pglite-socket and skips if absent. In frontend run `node node_modules/typescript/bin/tsc --noEmit --incremental false` and the normal production build in CI.
3. Verify marketplaceAccountId, the connected seller, and the stored warehouse code on each existing order. Check for placeholder WH1 values, missing seller links, historical PICKING rows without lists, and already packed orders. Reconcile them against the seller portal before enabling processing. An order ID must be unique within a user, including across sellers. Conflicting ownership is rejected.
4. Verify the business model comes from the seller GET, stored order or connection credentials. When the model is absent or blank, both flows share the same fresh WP checks for picking and RTD, and the same packet checks for shipping. AP requires explicit Omni confirmation. Unsupported or conflicting models block processing. Warehouse codes must match the seller-specific GET and stored order. If configured, credentials.warehouseCode or credentials.warehouseCodes further restricts ownership. Confirm warehouse mapping with the seller. Ensure callbacks identify the account using its token or unambiguous merchant mapping. Configure MYNTRA_WEBHOOK_API_KEY for shared-key callbacks. Generic request logging excludes the order and callback payloads.
5. Roll out backend first in staging, then frontend. With test sellers verify PPMP WP sends no Accept, Omni AP sends one Accept, and a second click reuses the same picklist. Check hold, cancellation, multi-line quantities and cross-seller separation. Verify the actual post-RTD GET codes for the seller, tag numbers, seller invoice tax entries if applicable, packet PDFs and tracking-based Ready to Ship. Confirm shipped and delivered callbacks. Use the direct RTD endpoint for multi-line seller invoices and package barcodes. The bulk UI uses Myntra-generated invoices.
6. After staging approval, release the backend and frontend together using normal deployment tooling. Monitor failed orders, stock reconciliation warnings, and orders remaining in DISPATCH. Allow for a transaction and bounded partner calls per order. Check database pool usage before increasing batch concurrency.

## Recovery

Myntra and PostgreSQL cannot share one atomic commit. After a timeout, check the upstream state before retrying. If RTD is recorded locally, retrying process-picking validates the order and checks the existing packet before another Ready to Ship request. An RTS server error, timeout or 8016 response triggers a read-only packet check. Confirmed ready, shipped or delivered lines can advance. PACKED alone leaves the order in DISPATCH with the same tags. Unresolved upstream server failures return HTTP 502 for single orders. Check the seller portal before retrying. Persistent errors require Myntra support to investigate the packet and tracking number. If Myntra has a packet but the local transaction failed, reconcile the packet, tracking number and used tags with the warehouse before resuming. Never reset packet state or release a potentially used tag blindly. A PDF retrieval failure can be retried through fetch-documents without repeating RTD.

The existing inventory integration runs after the transaction records its stock claim. Replays do not deduct twice. If that integration fails or the worker stops after committing the claim, reconcile stock separately. For rollback pause processing, reconcile in-flight orders and revert both application releases. Preserve existing inventory claims, tags and picklists.

## Changed files

Backend paths are relative to backend.

- src/services/myntraOrder.service.js
- src/services/myntraFulfillment.js
- src/services/marketplaceAccount.service.js
- src/controllers/myntraOrder.controller.js
- src/routes/myntraOutbound.routes.js
- src/middleware/myntraWebhookAuth.middleware.js
- src/middleware/activityLogger.middleware.js
- src/middleware/error.middleware.js
- src/utils/activityContext.js
- test/myntra/fulfillment.test.js
- test/myntra/transactions.test.js
- MYNTRA-V4-FULFILLMENT.md

Frontend paths are relative to frontend/src/components/Dashboard/OrderProcess/Myntra/Order.

- Order.tsx
- components/OrderDetailsModal.tsx
- components/ProcessPickingModal.tsx
- components/TransitTagLoopModal.tsx
- services/myntraOrder.service.ts
- types.ts
- utils/myntraPicklistExcel.ts
