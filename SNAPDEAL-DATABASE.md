# Snapdeal persistence

The [Phase 2 migration](./prisma/migrations/20261230150000_snapdeal_sync_data/migration.sql) extends the [existing connection flow](./SNAPDEAL.md). It contains no data changes, backfills or resets. The marketplace code must already be `SNAPDEAL`. The SQL and the [Prisma models](./prisma/schema.prisma) are both required. Prisma alone cannot describe the check constraints or policies.

## Ownership and access

The tenant is the workspace owner stored in MarketplaceAccount.userId. The authenticated member is SnapdealConnection.userId. The existing encrypted seller grant remains the only Snapdeal credential store. MarketplaceConnection is used by other channels and has no new credential fields.

Use [withSnapdealData](./src/modules/snapdeal/data.js) for internal persistence. Supply workspaceId and actualUserId from authenticated server context, marketplaceAccountId from the selected row and environment from the selected grant. The helper checks the active account, active marketplace, environment, owner, actor and verified grant. It binds the existing keyed seller identity to a configuration on first use. A different primary email for that account or the same seller under another row in the workspace requires reconciliation. Disconnecting removes credentials and leaves sync data inaccessible through the helper until the same seller reconnects.

All keys below are scoped to workspace, account and environment unless otherwise indicated. Composite references reject a non-Snapdeal account, an order under another seller or a variant, inventory or warehouse owned by another workspace. Legacy variants with no userId must have ownership resolved before mapping. No legacy row is repaired automatically.

All eight new tables use forced PostgreSQL row-level security. The helper sets workspace, account and environment with transaction-local settings. Use a runtime role without superuser or BYPASSRLS privileges. Treat database credentials and scope settings as trusted server capabilities. Do not allow arbitrary client SQL. Existing shared tables retain their existing access rules.

## Data boundaries

| Record | Identity and behavior |
| --- | --- |
| SnapdealSellerConfiguration | One per scope. Stores the seller identity digest and typed mode entries from [seller configuration](https://sellerapis.snapdeal.com/reference/sellerconfig). Changing order counts stay out of configuration. |
| SnapdealOrderData | One [package](https://sellerapis.snapdeal.com/reference/ordersnew) per existing Order. packageReferenceCode is unique per scope. Keep customer, courier, tracking, fulfillment channel and general status on Order. A future importer must allocate an account- and environment-aware internal orderNumber because the core order number is unique across a workspace. |
| SnapdealOrderItemData | One suborder per existing OrderItem. The item must belong to the same Order as the package. suborderCode and non-null siReferenceCode are unique per scope. orderCode may repeat. Keep local variant, SKU, name and quantity on OrderItem. Replayed snapshots only advance on newer source timestamps. Reassignment after a package split requires explicit reconciliation. |
| SnapdealProductMapping | SUPC and seller SKU each resolve to one mapping per scope. Product and variant must match. Choosing a warehouse requires that variant's inventory row at that warehouse. Existing ProductInventory remains authoritative. SkuMapping lacks an account and variant reference. |
| SnapdealFeedJob | Shared [inventory](https://sellerapis.snapdeal.com/reference/description-4) and [price](https://sellerapis.snapdeal.com/reference/description-5) submission lifecycle. Each kind has a caller-supplied stable requestKey and a unique uploadId when assigned. An identical enqueue returns false. Do not submit again. Conflicting payloads or upload IDs fail. Local idempotency cannot guarantee remote delivery after a network timeout. |
| SnapdealFeedLine | One SUPC per job. Stores the outbound quantity or the two prices for retry and audit. Referenced mappings cannot be deleted while lines reference them. |
| SnapdealSyncLog | One summary per operation and runKey. Record the start before recording final counts. Finished runs are preserved on replay. |
| SnapdealWebhookEvent | [Seller notifications](https://sellerapis.snapdeal.com/reference/description-1) document HTTPS delivery via Amazon SNS. Deduplicate verified notifications by topicArn and messageId. Store only routing metadata and processing times. Subscription confirmations, unverified requests and raw payloads stay out of this table. |

All application keys, states and timestamps used for processing are internal. See the [endpoint contracts](./SNAPDEAL-API.md) for wire fields. This phase does not register a webhook, call seller APIs or schedule jobs.

## Money and timestamps

Store price and MRP using PostgreSQL numeric(21,2) and Prisma.Decimal. The existing Float fields remain untouched. The item extension preserves exact source amounts for financial calculations. Use decimal strings, bigint, Prisma.Decimal or safe integer input. Parse large numeric literals losslessly before calling the repository. Serialize decimals as strings. Reject excess precision before PostgreSQL can round. No currency unit conversion is assumed.

New timestamps use timestamptz(3). Pass valid Date objects and serialize with toISOString() for UTC. Existing timestamp columns are unchanged.

## Deployment and verification

Run the normal migration review after the two Phase 1 migrations. Check pending migrations and generate the Prisma client from the final schema. Apply through the release process with prisma migrate deploy. The migration runs in one transaction with a five-second lock acquisition timeout. It adds compound unique indexes on shared tables to support scoped foreign keys. Building these indexes can block writes, so schedule an appropriate deployment window for large tables. A timeout rolls back the transaction. Inspect migration status before retrying. Do not reset the database or use db push to replace the migration.

Run `node --test --test-force-exit test/snapdeal/*.test.js` from backend. The data suite generates the shared schema from local Prisma metadata, seeds two workspaces, applies the migration to in-memory PostgreSQL and points Prisma at an ephemeral loopback socket. It checks unchanged shared rows, tenant isolation, exact money, UTC instants, duplicate notifications, feed retries, conflicting uploads and out-of-order snapshots.
