-- CreateTable (safe & idempotent, zero data loss)
CREATE TABLE IF NOT EXISTS "Myntra_Orders" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "sellerOrderId" TEXT NOT NULL,
    "packetId" TEXT,
    "trackingNumber" TEXT,
    "warehouse" TEXT,
    "sku" TEXT,
    "orderLineIds" JSONB,
    "itemsCount" INTEGER NOT NULL DEFAULT 1,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "onHold" BOOLEAN NOT NULL DEFAULT false,
    "orderedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rawPayload" JSONB,
    "lastWebhookEvent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Myntra_Orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Myntra_Orders_userId_sellerOrderId_key" ON "Myntra_Orders"("userId", "sellerOrderId");
CREATE INDEX IF NOT EXISTS "Myntra_Orders_userId_idx" ON "Myntra_Orders"("userId");
CREATE INDEX IF NOT EXISTS "Myntra_Orders_marketplaceAccountId_idx" ON "Myntra_Orders"("marketplaceAccountId");
CREATE INDEX IF NOT EXISTS "Myntra_Orders_packetId_idx" ON "Myntra_Orders"("packetId");
CREATE INDEX IF NOT EXISTS "Myntra_Orders_status_idx" ON "Myntra_Orders"("status");
