# NetuOrderOS private Amazon India operations

## Before deployment

Only an organization administrator with VPS access should run these commands. Confirm in Seller Central that Chakudee belongs to the authorized organization and that the seller ID and self-authorization come from the same account and production app. A display name or marketplace participation alone cannot establish ownership. Follow [Amazon private authorization](https://developer-docs.amazon.com/sp-api/docs/self-authorization). Never paste a token into chat, a web form, an argument, a shell command, a file or an environment variable. Use an interactive SSH TTY without session capture, shell tracing, debug logging, APM request capture or clipboard history.

Git tracks .env in this checkout. The local Amazon encryption key matches HEAD. Treat committed secrets as compromised. Secure an encrypted recovery copy outside the checkout first. Remove .env from version control in a coordinated change (git rm --cached -- .env preserves the local file), exclude it from release archives and review repository history/access. Protect each server's file before pulling a removal commit. Rotate exposed credentials including any still-valid LWA secret, review other tracked credentials, and revoke/reissue exposed seller authorizations. Untracking does not remove history. Review prior BullMQ results, activity logs and legacy webstores under the organization's retention policy.

Use a clean release directory with the existing PostgreSQL schema, supported Node runtime (tested locally on Node 26), lockfile and a restricted service account. Supply secrets separately from a secret manager or owner-only configuration file (0600). Never copy the Git version of .env onto a VPS. Environment variables take precedence over dotenv. Keep the old key available securely until the audit and any migration are complete.

| Setting | VPS value or purpose |
| --- | --- |
| DATABASE_URL | Existing database with Amazon integration tables, TLS and least privilege |
| AMAZON_LWA_CLIENT_ID and AMAZON_LWA_CLIENT_SECRET | Matching production app LWA pair |
| AMAZON_TOKEN_ENCRYPTION_KEY | Independent secret, minimum 32 bytes. Generate 32 random bytes encoded as 64 hex characters in a secret manager. Existing text is SHA-256 derived exactly as before. |
| AMAZON_PRIVATE_SELLERS | Comma-separated USER_ID:SELLER_ID pairs from independently verified organization records. Include all eligible existing sync accounts before rollout. No wildcard. Missing bindings block runtime token use and CLI connection operations. |
| AMAZON_SP_API_APP_ID and AMAZON_OAUTH_REDIRECT_URI | Retain registered settings for future OAuth. Neither is sent in the self-authorized LWA refresh grant. |
| AMAZON_SP_API_REGION and AMAZON_DEFAULT_MARKETPLACE_ID | EU and A21TJRUUN4KGV. CLI pins these and https://sellingpartnerapi-eu.amazon.com. |
| AMAZON_SYNC_ENABLED and AMAZON_SP_API_BETA | Set both to false during maintenance. Only enable sync after checks. |

Public login, callback and reconnect return 404. The existing implementation remains in source for future review, including single-use state and tenant checks. The former webstore test-spapi route is removed. Webstore credential fields are suppressed on reads and stripped from validated writes. Use status and disconnect with an authenticated owner. Disconnect clears local credentials and invalidates subsequent cache use. In-flight requests may finish. Revoke the authorization separately in Seller Central when necessary.

The existing public SNS webhook lacks signature verification and follows a supplied confirmation URL. Block external access to /api/v1/amazon/notifications/webhook at ingress until verified SNS delivery and topic authorization are in place. Cron and manual sync do not depend on it.

## VPS rollout and recovery

1. Back up the database and old secret version securely. Test restoring to an isolated database. Stop API writers, cron processes and queue workers on every node during rotation or import. Use the backend directory. Do not reset, seed, push schema or run destructive migrations. This change has no schema migration.
2. Install, check and audit using the prior production key. The audit reads Amazon connections and counts webstores with non-null legacy SP-API secret fields without printing values. Use read-only database privileges for audit and test when possible.

~~~sh
npm ci
npm test
node scripts/amazon-private.js audit
~~~

3. Resolve any unreadable ciphertext, missing connected tokens or legacy JSON credentials before import. Audit fails closed for these. Webstore counts are informational and require separate review. No legacy fields are automatically cleared. If the original explicit key is unknown, restore its exact value from a trusted backup. For historic JWT/default fallback, short keys, mixed keys or plaintext JSON, use an isolated offline migration on the restored copy. Recover the exact original material from secure history, derive SHA-256 over its original UTF-8 text and authenticate each AES-GCM record using the original 12-byte IV and 16-byte tag. Reconcile each account and token with its owner. Reauthorize unverifiable accounts. Stage validated replacements encrypted with the new key, verify round trips and counts, and update only reviewed Amazon rows by ID and version inside a transaction. Rehearse rollback. Never enable a fallback on the live service. The supplied rotation command covers readable, dedicated-key ciphertext only.
4. For a compromised readable key, generate and securely retain a fresh 64-hex key. If there are encrypted rows, keep the old key configured and run the command below once. It audits again inside a serializable transaction, re-encrypts only Amazon ciphertext, verifies each saved value before commit and prompts twice without echo. It does not activate the key. With zero tokens simply configure the fresh key.

~~~sh
node scripts/amazon-private.js rotate-key
~~~

5. Activate the new secret across all processes and repeat audit. Check counts match. After an uncertain commit, audit using each secured key version separately before any retry. On failure keep writers stopped and recover the matching database snapshot and configuration together. Never restore an old key over new ciphertext.
6. Use an active, verified, unlocked owner and an active AMAZON marketplace. The existing account must already match by amazonSellerId or, if unset, sellerCode. IDs below are placeholders. Use the literal new only to provision a missing account. Run one import command, then test with the returned account ID.

~~~sh
node scripts/amazon-private.js audit
# For a single approved binding and an existing account with no connection row
node scripts/amazon-private.js import-existing
node scripts/amazon-private.js test-existing
# Alternatively, specify the identifiers explicitly
node scripts/amazon-private.js import USER_ID ACCOUNT_ID SELLER_ID
# Only for initial provisioning
node scripts/amazon-private.js import USER_ID new SELLER_ID
node scripts/amazon-private.js test USER_ID ACCOUNT_ID SELLER_ID
~~~

7. Import prompts for the refresh token only after preflight. It checks LWA, India and seller-scoped listings before any writes. It preserves sync timestamps, rejects conflicting sellers across owners and rechecks the target inside the transaction. Recheck IDs and status before retrying a conflict. Test always exchanges a fresh token, bypasses cache and performs only SP-API GETs. No sync, database writes or response payload output. An empty results array proves request access only. Prerequisite failures stop later checks. HTTP 403 can reflect roles or account eligibility. Retry throttling later.
8. Restart API and workers using the existing supervisor with refreshed environment, verify owner status and check one controlled sync. Re-enable scheduled jobs only after reconciliation. Roll back code with compatible keys and bindings. Do not restore exposed secrets to service.

## Roles and Orders migration review

[Amazon's operation role table](https://developer-docs.amazon.com/sp-api/docs/role-mappings) lists alternatives. Product Listing is one documented role common to all these EU reads. Confirm actual production grants in the developer console and via test. LWA uses application credentials and the seller grant, with no independent SP-API role.

| Read | Eligible role examples |
| --- | --- |
| getMarketplaceParticipations and local India check | Product Listing or Selling Partner Insights in EU |
| getOrders v0 and searchOrders 2026 | Product Listing, Inventory and Order Tracking, or Amazon Fulfillment |
| searchListingsItems | Product Listing or Inventory and Order Tracking |
| getInventorySummaries | Amazon Fulfillment or Product Listing. FBA inventory only. |

The live writer remains on v0. The CLI compares request availability for both versions on a one-day window and requests no buyer or recipient data. See [migration guide](https://developer-docs.amazon.com/sp-api/docs/orders-api-migration-guide), [searchOrders](https://developer-docs.amazon.com/sp-api/reference/searchorders), [Amazon model](https://github.com/amzn/selling-partner-api-models/blob/main/models/orders-api-model/orders_2026-01-01.json) and [PII eligibility](https://developer-docs.amazon.com/sp-api/docs/access-orders-pii).

- Replace GET /orders/v0/orders with GET /orders/2026-01-01/orders behind a versioned adapter. Use marketplaceIds, maxResultsPerPage (1-100) and exactly one lower bound, createdAfter for history or lastUpdatedAfter for incremental. Use matching upper bounds at least two minutes behind now. Preserve the existing 30-minute overlap. Rename OrderStatuses and FulfillmentChannels filters to fulfillmentStatuses and fulfilledBy.
- Read orders directly instead of payload.Orders. Pass pagination.nextToken as paginationToken with every other filter unchanged. Tokens expire in 24 hours. Replay the fixed window idempotently on expiry. Today's ten-page cap advances lastOrderSyncAt even on truncation or partial failure, and only the first v0 item page is consumed. Before cutover, require all pages and item writes to succeed before advancing the watermark to the window end. Save a resumable cursor separately or split windows. Keep historical work independent of incremental checkpoints.
- Inline orderItems replace per-order getOrderItems. For targeted reads use GET /orders/2026-01-01/orders/{orderId} and its order object. The existing v0 service also wraps single-order, address and buyer-info calls. Request only required includedData groups.
- Map orderId to AmazonOrderId and existing orderNumber/channelOrderId, createdTime to purchaseDate and lastUpdatedTime to the update timestamp used for reconciliation. Keep the userId/orderNumber unique key and reject account collisions. FULFILLMENT supplies fulfillment.fulfillmentStatus, fulfilledBy and shipByWindow bounds. Translate CANCELLED to Canceled, PARTIALLY_SHIPPED to PartiallyShipped and other upper snake case states explicitly through the existing status/payment mapping. Map AMAZON to AFN and MERCHANT to MFN. Flag unknown states for review.
- Use salesChannel.marketplaceName and programs membership for PRIME, AMAZON_BUSINESS and PREORDER. Preserve shipServiceLevel and unavailable legacy order types when omitted. PAYMENT supplies payment.paymentExecutions[].paymentMethod. Define handling for split payment before rollout.
- PROCEEDS supplies proceeds.grandTotal and line proceeds.breakdowns. Map ITEM and SHIPPING subtotals and TAX detailedBreakdowns by ITEM or SHIPPING subtype. Check currency and precision before dividing line total by quantity. Preserve missing amounts instead of forcing zero. Use orderItemId as amazonOrderItemCode within orderId, product.sellerSku/asin/title and quantityOrdered for existing variant matching.
- Keep v0 restricted reads behind appropriate restricted role and RDT checks. The v2026 API uses role and order eligibility without an RDT. BUYER and RECIPIENT may be withheld. Direct-to-Consumer Shipping (Restricted) applies to eligible merchant-fulfilled shipping data. Tax roles have distinct access. Never overwrite known customer data with absent fields.
- Before switching writers, compare sanitized fixture results and a read-only production sample covering mixed fulfillment, cancellations, partial shipments, tax, missing PII, pagination and retries. Reconcile IDs, item counts and INR totals. Enable one writer at a time and retain v0 rollback while supported.

## Changed files

Paths are relative to the backend root. No .env edit, database schema change or dependency update is part of this work.

| Files | Change |
| --- | --- |
| .env.example | Empty Amazon placeholders and approved seller bindings |
| scripts/amazon-private.js, scripts/amazon-private-service.js | Hidden TTY input, audit, rotation, authorization transaction and read-only test |
| src/modules/amazon/auth/privatePolicy.js | Organization-approved owner and seller pairs |
| src/modules/amazon/auth/amazonAuth.routes.js, src/modules/amazon/auth/amazonAuth.controller.js, src/modules/amazon/auth/amazonAuth.service.js | Disable public OAuth entry points, sanitize errors, share participation persistence, enforce scoped disconnect |
| src/modules/amazon/common/crypto.js, src/modules/amazon/common/logger.js | Explicit AES key, rotation support and redaction |
| src/modules/amazon/client/spApiClient.js, src/modules/amazon/jobs/amazonQueue.js | Shared LWA grant, sanitized errors, status and cache checks, no token returned to Redis |
| src/modules/amazon/orders/amazonOrderSync.service.js | Reject existing order collisions across accounts, including unassigned rows |
| src/modules/amazon/shipments/amazonShipments.routes.js, src/modules/amazon/shipments/spApiShippingDocs.service.js | Scope shipment requests and tracking updates to account owner |
| src/repositories/marketplaceAccount.repository.js, src/services/marketplaceAccount.service.js | Omit connection secrets, protect linked identities, block Myntra connection writes to Amazon and route Amazon disconnects safely |
| src/config/prisma.js, src/utils/activityContext.js | Limit Prisma logging, omit webstore secrets and redact sensitive activity changes |
| src/controllers/webstore.controller.js, src/routes/webstore.routes.js, src/services/webstore.service.js, src/validations/webstore.validation.js | Remove legacy test endpoint and credential inputs |
| test/amazon/private.test.js | Offline mocked tests for security, lifecycle, transport and routes |
| AMAZON-PRIVATE.md | Deployment, recovery, role verification and migration review |
