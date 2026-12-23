-- Non-destructive migration: add Myntra_Picklists, Myntra_Returns, picklistId on Myntra_Orders, and User relations

-- 1. CreateTable Myntra_Picklists
CREATE TABLE IF NOT EXISTS "Myntra_Picklists" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "picklistId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PICK_INITIATED',
    "orderCount" INTEGER NOT NULL DEFAULT 0,
    "totalQuantity" INTEGER NOT NULL DEFAULT 0,
    "type" TEXT NOT NULL DEFAULT 'Single',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Myntra_Picklists_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Myntra_Picklists_picklistId_key" ON "Myntra_Picklists"("picklistId");
CREATE INDEX IF NOT EXISTS "Myntra_Picklists_userId_idx" ON "Myntra_Picklists"("userId");
CREATE INDEX IF NOT EXISTS "Myntra_Picklists_status_idx" ON "Myntra_Picklists"("status");

-- 2. AlterTable Myntra_Orders: add picklistId safely
ALTER TABLE "Myntra_Orders" ADD COLUMN IF NOT EXISTS "picklistId" TEXT;
CREATE INDEX IF NOT EXISTS "Myntra_Orders_picklistId_idx" ON "Myntra_Orders"("picklistId");

-- 3. CreateTable Myntra_Returns
CREATE TABLE IF NOT EXISTS "Myntra_Returns" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "returnId" TEXT NOT NULL,
    "returnReferenceId" TEXT,
    "returnType" TEXT NOT NULL DEFAULT 'CUSTOMER_RETURN',
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "sellerOrderId" TEXT,
    "packetId" TEXT,
    "orderLineId" TEXT,
    "trackingNumber" TEXT,
    "returnWarehouseCode" TEXT,
    "reason" TEXT,
    "items" JSONB,
    "createdOn" TIMESTAMP(3),
    "rawPayload" JSONB,
    "lastWebhookEvent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Myntra_Returns_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Myntra_Returns_userId_returnId_key" ON "Myntra_Returns"("userId", "returnId");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_userId_idx" ON "Myntra_Returns"("userId");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_marketplaceAccountId_idx" ON "Myntra_Returns"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_sellerOrderId_idx" ON "Myntra_Returns"("sellerOrderId");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_packetId_idx" ON "Myntra_Returns"("packetId");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_returnType_idx" ON "Myntra_Returns"("returnType");
CREATE INDEX IF NOT EXISTS "Myntra_Returns_status_idx" ON "Myntra_Returns"("status");

-- 4. AddForeignKey constraints safely (idempotent, zero data loss)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Myntra_Orders_picklistId_fkey') THEN
        ALTER TABLE "Myntra_Orders" ADD CONSTRAINT "Myntra_Orders_picklistId_fkey"
            FOREIGN KEY ("picklistId") REFERENCES "Myntra_Picklists"("picklistId") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Myntra_Orders_userId_fkey') THEN
        ALTER TABLE "Myntra_Orders" ADD CONSTRAINT "Myntra_Orders_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Myntra_Picklists_userId_fkey') THEN
        ALTER TABLE "Myntra_Picklists" ADD CONSTRAINT "Myntra_Picklists_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Myntra_Returns_userId_fkey') THEN
        ALTER TABLE "Myntra_Returns" ADD CONSTRAINT "Myntra_Returns_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
