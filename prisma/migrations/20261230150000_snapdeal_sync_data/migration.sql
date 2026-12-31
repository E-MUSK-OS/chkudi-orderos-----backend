BEGIN;
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "SnapdealFeedKind" AS ENUM ('INVENTORY', 'PRICING');

-- CreateEnum
CREATE TYPE "SnapdealSyncState" AS ENUM ('QUEUED', 'RUNNING', 'SUBMITTED', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "SnapdealSellerConfiguration" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "marketplaceId" TEXT NOT NULL,
    "marketplaceCode" TEXT NOT NULL DEFAULT 'SNAPDEAL',
    "sellerIdentity" TEXT NOT NULL,
    "fulfilmentModes" JSONB NOT NULL DEFAULT '[]',
    "fetchedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SnapdealSellerConfiguration_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment")
);

-- CreateTable
CREATE TABLE "SnapdealOrderData" (
    "orderId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "packageReferenceCode" TEXT NOT NULL,
    "manifestCode" TEXT,
    "manifestByDate" TIMESTAMPTZ(3),
    "invoiceNumber" TEXT,
    "sourceUpdatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SnapdealOrderData_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "SnapdealOrderItemData" (
    "orderItemId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "suborderCode" TEXT NOT NULL,
    "siReferenceCode" TEXT,
    "orderCode" TEXT,
    "siStatusCode" TEXT NOT NULL,
    "supc" TEXT NOT NULL,
    "price" DECIMAL(21,2) NOT NULL,
    "mrp" DECIMAL(21,2),
    "sourceUpdatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SnapdealOrderItemData_pkey" PRIMARY KEY ("orderItemId")
);

-- CreateTable
CREATE TABLE "SnapdealProductMapping" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "supc" TEXT NOT NULL,
    "sellerSku" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productVariantId" TEXT NOT NULL,
    "warehouseId" TEXT,

    CONSTRAINT "SnapdealProductMapping_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment","supc")
);

-- CreateTable
CREATE TABLE "SnapdealFeedJob" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "kind" "SnapdealFeedKind" NOT NULL,
    "requestKey" TEXT NOT NULL,
    "uploadId" TEXT,
    "state" "SnapdealSyncState" NOT NULL DEFAULT 'QUEUED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SnapdealFeedJob_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment","kind","requestKey")
);

-- CreateTable
CREATE TABLE "SnapdealFeedLine" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "kind" "SnapdealFeedKind" NOT NULL,
    "requestKey" TEXT NOT NULL,
    "supc" TEXT NOT NULL,
    "availableInventory" INTEGER,
    "mrp" DECIMAL(21,2),
    "sellingPrice" DECIMAL(21,2),
    "state" "SnapdealSyncState" NOT NULL DEFAULT 'QUEUED',

    CONSTRAINT "SnapdealFeedLine_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment","kind","requestKey","supc")
);

-- CreateTable
CREATE TABLE "SnapdealSyncLog" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "operation" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "state" "SnapdealSyncState" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "processed" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SnapdealSyncLog_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment","operation","runKey")
);

-- CreateTable
CREATE TABLE "SnapdealWebhookEvent" (
    "workspaceId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "environment" "MarketplaceEnvironment" NOT NULL,
    "topicArn" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "notificationType" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SnapdealWebhookEvent_pkey" PRIMARY KEY ("workspaceId","marketplaceAccountId","environment","topicArn","messageId")
);

-- CreateIndex
CREATE INDEX "SnapdealSellerConfiguration_marketplaceAccountId_idx" ON "SnapdealSellerConfiguration"("marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealSellerConfiguration_workspaceId_environment_sellerI_key" ON "SnapdealSellerConfiguration"("workspaceId", "environment", "sellerIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealOrderData_orderId_workspaceId_marketplaceAccountId_key" ON "SnapdealOrderData"("orderId", "workspaceId", "marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "sd_packageReferenceCode_key" ON "SnapdealOrderData"("workspaceId", "marketplaceAccountId", "environment", "packageReferenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "sd_orderId_key" ON "SnapdealOrderData"("workspaceId", "marketplaceAccountId", "environment", "orderId");

-- CreateIndex
CREATE INDEX "SnapdealOrderItemData_orderId_idx" ON "SnapdealOrderItemData"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealOrderItemData_orderItemId_orderId_key" ON "SnapdealOrderItemData"("orderItemId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "sd_suborderCode_key" ON "SnapdealOrderItemData"("workspaceId", "marketplaceAccountId", "environment", "suborderCode");

-- CreateIndex
CREATE UNIQUE INDEX "sd_siReferenceCode_key" ON "SnapdealOrderItemData"("workspaceId", "marketplaceAccountId", "environment", "siReferenceCode");

-- CreateIndex
CREATE INDEX "SnapdealProductMapping_productVariantId_warehouseId_idx" ON "SnapdealProductMapping"("productVariantId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "sd_sellerSku_key" ON "SnapdealProductMapping"("workspaceId", "marketplaceAccountId", "environment", "sellerSku");

-- CreateIndex
CREATE INDEX "SnapdealFeedJob_workspaceId_marketplaceAccountId_environmen_idx" ON "SnapdealFeedJob"("workspaceId", "marketplaceAccountId", "environment", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealFeedJob_workspaceId_marketplaceAccountId_environmen_key" ON "SnapdealFeedJob"("workspaceId", "marketplaceAccountId", "environment", "kind", "uploadId");

-- CreateIndex
CREATE INDEX "SnapdealFeedLine_workspaceId_marketplaceAccountId_environme_idx" ON "SnapdealFeedLine"("workspaceId", "marketplaceAccountId", "environment", "supc");

-- CreateIndex
CREATE INDEX "SnapdealSyncLog_workspaceId_marketplaceAccountId_environmen_idx" ON "SnapdealSyncLog"("workspaceId", "marketplaceAccountId", "environment", "startedAt");

-- CreateIndex
CREATE INDEX "SnapdealWebhookEvent_workspaceId_marketplaceAccountId_envir_idx" ON "SnapdealWebhookEvent"("workspaceId", "marketplaceAccountId", "environment", "processedAt", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_id_userId_key" ON "Warehouse"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_id_userId_key" ON "Product"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_id_productId_userId_key" ON "ProductVariant"("id", "productId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductInventory_productVariantId_warehouseId_userId_key" ON "ProductInventory"("productVariantId", "warehouseId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Marketplace_id_marketplaceCode_key" ON "Marketplace"("id", "marketplaceCode");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceAccount_id_userId_marketplaceId_key" ON "MarketplaceAccount"("id", "userId", "marketplaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_id_userId_marketplaceAccountId_key" ON "Order"("id", "userId", "marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_id_orderId_key" ON "OrderItem"("id", "orderId");

-- AddForeignKey
ALTER TABLE "SnapdealSellerConfiguration" ADD CONSTRAINT "SnapdealSellerConfiguration_marketplaceAccountId_workspace_fkey" FOREIGN KEY ("marketplaceAccountId", "workspaceId", "marketplaceId") REFERENCES "MarketplaceAccount"("id", "userId", "marketplaceId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealSellerConfiguration" ADD CONSTRAINT "SnapdealSellerConfiguration_marketplaceId_marketplaceCode_fkey" FOREIGN KEY ("marketplaceId", "marketplaceCode") REFERENCES "Marketplace"("id", "marketplaceCode") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealOrderData" ADD CONSTRAINT "SnapdealOrderData_orderId_workspaceId_marketplaceAccountId_fkey" FOREIGN KEY ("orderId", "workspaceId", "marketplaceAccountId") REFERENCES "Order"("id", "userId", "marketplaceAccountId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealOrderData" ADD CONSTRAINT "SnapdealOrderData_workspaceId_marketplaceAccountId_environ_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment") REFERENCES "SnapdealSellerConfiguration"("workspaceId", "marketplaceAccountId", "environment") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealOrderItemData" ADD CONSTRAINT "SnapdealOrderItemData_orderItemId_orderId_fkey" FOREIGN KEY ("orderItemId", "orderId") REFERENCES "OrderItem"("id", "orderId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealOrderItemData" ADD CONSTRAINT "SnapdealOrderItemData_workspaceId_marketplaceAccountId_env_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment", "orderId") REFERENCES "SnapdealOrderData"("workspaceId", "marketplaceAccountId", "environment", "orderId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealProductMapping" ADD CONSTRAINT "SnapdealProductMapping_workspaceId_marketplaceAccountId_en_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment") REFERENCES "SnapdealSellerConfiguration"("workspaceId", "marketplaceAccountId", "environment") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealProductMapping" ADD CONSTRAINT "SnapdealProductMapping_productId_workspaceId_fkey" FOREIGN KEY ("productId", "workspaceId") REFERENCES "Product"("id", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealProductMapping" ADD CONSTRAINT "SnapdealProductMapping_productVariantId_productId_workspac_fkey" FOREIGN KEY ("productVariantId", "productId", "workspaceId") REFERENCES "ProductVariant"("id", "productId", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealProductMapping" ADD CONSTRAINT "SnapdealProductMapping_warehouseId_workspaceId_fkey" FOREIGN KEY ("warehouseId", "workspaceId") REFERENCES "Warehouse"("id", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealProductMapping" ADD CONSTRAINT "SnapdealProductMapping_productVariantId_warehouseId_worksp_fkey" FOREIGN KEY ("productVariantId", "warehouseId", "workspaceId") REFERENCES "ProductInventory"("productVariantId", "warehouseId", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealFeedJob" ADD CONSTRAINT "SnapdealFeedJob_workspaceId_marketplaceAccountId_environme_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment") REFERENCES "SnapdealSellerConfiguration"("workspaceId", "marketplaceAccountId", "environment") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealFeedLine" ADD CONSTRAINT "sd_line_job_fk" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment", "kind", "requestKey") REFERENCES "SnapdealFeedJob"("workspaceId", "marketplaceAccountId", "environment", "kind", "requestKey") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealFeedLine" ADD CONSTRAINT "sd_line_mapping_fk" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment", "supc") REFERENCES "SnapdealProductMapping"("workspaceId", "marketplaceAccountId", "environment", "supc") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealSyncLog" ADD CONSTRAINT "SnapdealSyncLog_workspaceId_marketplaceAccountId_environme_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment") REFERENCES "SnapdealSellerConfiguration"("workspaceId", "marketplaceAccountId", "environment") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SnapdealWebhookEvent" ADD CONSTRAINT "SnapdealWebhookEvent_workspaceId_marketplaceAccountId_envi_fkey" FOREIGN KEY ("workspaceId", "marketplaceAccountId", "environment") REFERENCES "SnapdealSellerConfiguration"("workspaceId", "marketplaceAccountId", "environment") ON DELETE CASCADE ON UPDATE RESTRICT;

-- Prisma does not express these domain checks or row-level policies.
ALTER TABLE "SnapdealSellerConfiguration"
  ADD CONSTRAINT "sd_marketplace" CHECK ("marketplaceCode" = 'SNAPDEAL'),
  ADD CONSTRAINT "sd_modes" CHECK (jsonb_typeof("fulfilmentModes") = 'array'),
  ADD CONSTRAINT "sd_identity" CHECK (btrim("sellerIdentity") <> '');
ALTER TABLE "SnapdealOrderData"
  ADD CONSTRAINT "sd_package" CHECK (btrim("packageReferenceCode") <> '');
ALTER TABLE "SnapdealOrderItemData"
  ADD CONSTRAINT "sd_suborder" CHECK (btrim("suborderCode") <> '' AND btrim("supc") <> ''
    AND ("siReferenceCode" IS NULL OR btrim("siReferenceCode") <> ''));
ALTER TABLE "SnapdealProductMapping"
  ADD CONSTRAINT "sd_mapping" CHECK (btrim("supc") <> '' AND btrim("sellerSku") <> '');
ALTER TABLE "SnapdealFeedJob"
  ADD CONSTRAINT "sd_job" CHECK (btrim("requestKey") <> '' AND ("uploadId" IS NULL OR btrim("uploadId") <> ''));
ALTER TABLE "SnapdealFeedLine"
  ADD CONSTRAINT "sd_feed_values" CHECK (
    ("kind" = 'INVENTORY' AND "availableInventory" IS NOT NULL AND "availableInventory" >= 0
     AND "mrp" IS NULL AND "sellingPrice" IS NULL)
    OR ("kind" = 'PRICING' AND "availableInventory" IS NULL AND "mrp" IS NOT NULL AND "sellingPrice" IS NOT NULL)
  );
ALTER TABLE "SnapdealSyncLog"
  ADD CONSTRAINT "sd_run" CHECK (btrim("operation") <> '' AND btrim("runKey") <> ''
    AND "processed" >= 0 AND "failed" >= 0 AND "finishedAt" >= "startedAt");
ALTER TABLE "SnapdealWebhookEvent"
  ADD CONSTRAINT "sd_message" CHECK (btrim("topicArn") <> '' AND btrim("messageId") <> ''
    AND btrim("notificationType") <> '' AND "processedAt" >= "receivedAt");

-- Only new tables. Transaction-local settings are assigned after authentication.
DO $migration$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'SnapdealSellerConfiguration', 'SnapdealOrderData', 'SnapdealOrderItemData',
    'SnapdealProductMapping', 'SnapdealFeedJob', 'SnapdealFeedLine',
    'SnapdealSyncLog', 'SnapdealWebhookEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', target);
    -- PostgreSQL applies USING as WITH CHECK too for an ALL policy.
    EXECUTE format($policy$
      CREATE POLICY snapdeal_account ON %I FOR ALL USING (
        "workspaceId" = current_setting('snapdeal.workspace', true)
        AND "marketplaceAccountId" = current_setting('snapdeal.account', true)
        AND "environment"::text = current_setting('snapdeal.environment', true)
      )
    $policy$, target);
  END LOOP;
END
$migration$;

COMMIT;
