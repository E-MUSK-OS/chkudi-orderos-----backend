-- AlterTable MarketplaceAccount
ALTER TABLE "MarketplaceAccount" ADD COLUMN IF NOT EXISTS "amazonSellerId" TEXT;
CREATE INDEX IF NOT EXISTS "MarketplaceAccount_amazonSellerId_idx" ON "MarketplaceAccount"("amazonSellerId");

-- AlterTable MarketplaceConnection
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "encryptedRefreshToken" TEXT;
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "tokenMetadata" JSONB;
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "grantedPermissions" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "marketplaceRegion" TEXT DEFAULT 'eu-west-1';
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "defaultMarketplaceId" TEXT;
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "authorizedAt" TIMESTAMP(3);
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "lastOrderSyncAt" TIMESTAMP(3);
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "lastInventorySyncAt" TIMESTAMP(3);
ALTER TABLE "MarketplaceConnection" ADD COLUMN IF NOT EXISTS "lastProductSyncAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "MarketplaceConnection_status_idx" ON "MarketplaceConnection"("status");

-- AlterTable Order
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "amazonOrderStatus" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "fulfillmentChannel" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "salesChannel" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "orderType" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "earliestShipDate" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "latestShipDate" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "isBusinessOrder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "isPrime" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "purchaseDate" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "shipServiceLevel" TEXT;
CREATE INDEX IF NOT EXISTS "Order_marketplaceAccountId_idx" ON "Order"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "Order_amazonOrderStatus_idx" ON "Order"("amazonOrderStatus");

-- AlterTable OrderItem
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "amazonOrderItemCode" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "asin" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "sellerSku" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "itemTax" DOUBLE PRECISION DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "shippingPrice" DOUBLE PRECISION DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "shippingTax" DOUBLE PRECISION DEFAULT 0;
CREATE INDEX IF NOT EXISTS "OrderItem_asin_idx" ON "OrderItem"("asin");
CREATE INDEX IF NOT EXISTS "OrderItem_amazonOrderItemCode_idx" ON "OrderItem"("amazonOrderItemCode");

-- CreateTable amazon_seller_marketplaces
CREATE TABLE IF NOT EXISTS "amazon_seller_marketplaces" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "marketplaceId" TEXT NOT NULL,
    "countryCode" VARCHAR(10) NOT NULL,
    "name" TEXT NOT NULL,
    "currency" VARCHAR(10) NOT NULL,
    "domainName" TEXT,
    "isParticipating" BOOLEAN NOT NULL DEFAULT true,
    "hasSuspendedListings" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "amazon_seller_marketplaces_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "amazon_seller_marketplaces_marketplaceAccountId_marketplaceId_key" ON "amazon_seller_marketplaces"("marketplaceAccountId", "marketplaceId");
CREATE INDEX IF NOT EXISTS "amazon_seller_marketplaces_marketplaceAccountId_idx" ON "amazon_seller_marketplaces"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "amazon_seller_marketplaces_marketplaceId_idx" ON "amazon_seller_marketplaces"("marketplaceId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_seller_marketplaces_marketplaceAccountId_fkey'
    ) THEN
        ALTER TABLE "amazon_seller_marketplaces" ADD CONSTRAINT "amazon_seller_marketplaces_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable amazon_sync_logs
CREATE TABLE IF NOT EXISTS "amazon_sync_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "syncType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "itemsProcessed" INTEGER NOT NULL DEFAULT 0,
    "itemsCreated" INTEGER NOT NULL DEFAULT 0,
    "itemsUpdated" INTEGER NOT NULL DEFAULT 0,
    "itemsFailed" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "details" JSONB,
    "triggeredBy" TEXT NOT NULL DEFAULT 'AUTOMATIC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amazon_sync_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "amazon_sync_logs_userId_idx" ON "amazon_sync_logs"("userId");
CREATE INDEX IF NOT EXISTS "amazon_sync_logs_marketplaceAccountId_idx" ON "amazon_sync_logs"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "amazon_sync_logs_syncType_idx" ON "amazon_sync_logs"("syncType");
CREATE INDEX IF NOT EXISTS "amazon_sync_logs_status_idx" ON "amazon_sync_logs"("status");
CREATE INDEX IF NOT EXISTS "amazon_sync_logs_startedAt_idx" ON "amazon_sync_logs"("startedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_sync_logs_userId_fkey'
    ) THEN
        ALTER TABLE "amazon_sync_logs" ADD CONSTRAINT "amazon_sync_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_sync_logs_marketplaceAccountId_fkey'
    ) THEN
        ALTER TABLE "amazon_sync_logs" ADD CONSTRAINT "amazon_sync_logs_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable amazon_webhook_events
CREATE TABLE IF NOT EXISTS "amazon_webhook_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "marketplaceAccountId" TEXT,
    "notificationId" TEXT,
    "notificationType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "processedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amazon_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "amazon_webhook_events_notificationId_key" ON "amazon_webhook_events"("notificationId");
CREATE INDEX IF NOT EXISTS "amazon_webhook_events_userId_idx" ON "amazon_webhook_events"("userId");
CREATE INDEX IF NOT EXISTS "amazon_webhook_events_marketplaceAccountId_idx" ON "amazon_webhook_events"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "amazon_webhook_events_notificationType_idx" ON "amazon_webhook_events"("notificationType");
CREATE INDEX IF NOT EXISTS "amazon_webhook_events_status_idx" ON "amazon_webhook_events"("status");
CREATE INDEX IF NOT EXISTS "amazon_webhook_events_createdAt_idx" ON "amazon_webhook_events"("createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_webhook_events_userId_fkey'
    ) THEN
        ALTER TABLE "amazon_webhook_events" ADD CONSTRAINT "amazon_webhook_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_webhook_events_marketplaceAccountId_fkey'
    ) THEN
        ALTER TABLE "amazon_webhook_events" ADD CONSTRAINT "amazon_webhook_events_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable amazon_report_jobs
CREATE TABLE IF NOT EXISTS "amazon_report_jobs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "reportId" TEXT,
    "reportDocumentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "parameters" JSONB,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "downloadedPath" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "amazon_report_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "amazon_report_jobs_userId_idx" ON "amazon_report_jobs"("userId");
CREATE INDEX IF NOT EXISTS "amazon_report_jobs_marketplaceAccountId_idx" ON "amazon_report_jobs"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "amazon_report_jobs_reportType_idx" ON "amazon_report_jobs"("reportType");
CREATE INDEX IF NOT EXISTS "amazon_report_jobs_status_idx" ON "amazon_report_jobs"("status");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_report_jobs_userId_fkey'
    ) THEN
        ALTER TABLE "amazon_report_jobs" ADD CONSTRAINT "amazon_report_jobs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_report_jobs_marketplaceAccountId_fkey'
    ) THEN
        ALTER TABLE "amazon_report_jobs" ADD CONSTRAINT "amazon_report_jobs_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable amazon_notification_subscriptions
CREATE TABLE IF NOT EXISTS "amazon_notification_subscriptions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "destinationId" TEXT,
    "notificationType" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "amazon_notification_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "amazon_notification_subscriptions_marketplaceAccountId_notificationType_key" ON "amazon_notification_subscriptions"("marketplaceAccountId", "notificationType");
CREATE INDEX IF NOT EXISTS "amazon_notification_subscriptions_userId_idx" ON "amazon_notification_subscriptions"("userId");
CREATE INDEX IF NOT EXISTS "amazon_notification_subscriptions_marketplaceAccountId_idx" ON "amazon_notification_subscriptions"("marketplaceAccountId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_notification_subscriptions_userId_fkey'
    ) THEN
        ALTER TABLE "amazon_notification_subscriptions" ADD CONSTRAINT "amazon_notification_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'amazon_notification_subscriptions_marketplaceAccountId_fkey'
    ) THEN
        ALTER TABLE "amazon_notification_subscriptions" ADD CONSTRAINT "amazon_notification_subscriptions_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
