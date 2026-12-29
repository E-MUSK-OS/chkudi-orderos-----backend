-- Safe, additive, non-destructive migration for Marketplace_Returns
CREATE TABLE IF NOT EXISTS "Marketplace_Returns" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceId" TEXT,
    "marketplaceName" VARCHAR(120) NOT NULL,
    "webstoreId" TEXT,
    "webstoreName" VARCHAR(180),
    "orderNo" VARCHAR(120) NOT NULL,
    "orderDate" TIMESTAMP(3),
    "channelOrderId" VARCHAR(120),
    "returnId" VARCHAR(120),
    "returnDate" TIMESTAMP(3) NOT NULL,
    "returnType" VARCHAR(60) NOT NULL DEFAULT 'BUYER_RETURN',
    "status" VARCHAR(60) NOT NULL DEFAULT 'RECEIVED',
    "fwdCourierPartner" VARCHAR(150),
    "fwdTrackingNo" VARCHAR(150),
    "marketplaceSku" VARCHAR(180),
    "productSku" VARCHAR(180) NOT NULL,
    "productName" VARCHAR(255),
    "category" VARCHAR(150),
    "transferIn" VARCHAR(100) DEFAULT 'Inventory',
    "reason" VARCHAR(255),
    "damagedQty" INTEGER NOT NULL DEFAULT 0,
    "undamagedQty" INTEGER NOT NULL DEFAULT 0,
    "returnQty" INTEGER NOT NULL DEFAULT 1,
    "returnAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "state" VARCHAR(120),
    "companyName" VARCHAR(180),
    "isWarehouseReturn" BOOLEAN NOT NULL DEFAULT false,
    "claimStatus" VARCHAR(60),
    "claimRemarks" TEXT,
    "claimUpdatedAt" TIMESTAMP(3),
    "rawPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Marketplace_Returns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Marketplace_Returns_userId_idx" ON "Marketplace_Returns"("userId");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_marketplaceName_idx" ON "Marketplace_Returns"("marketplaceName");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_webstoreName_idx" ON "Marketplace_Returns"("webstoreName");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_returnDate_idx" ON "Marketplace_Returns"("returnDate");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_productSku_idx" ON "Marketplace_Returns"("productSku");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_returnType_idx" ON "Marketplace_Returns"("returnType");
CREATE INDEX IF NOT EXISTS "Marketplace_Returns_state_idx" ON "Marketplace_Returns"("state");

DO $$
BEGIN
    ALTER TABLE "Marketplace_Returns"
        ADD CONSTRAINT "Marketplace_Returns_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
