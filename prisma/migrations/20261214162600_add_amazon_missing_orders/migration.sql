-- CreateTable (safe & idempotent, zero data loss)
CREATE TABLE IF NOT EXISTS "Amazon_MissingOrders" (
    "id" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "awb" TEXT NOT NULL,
    "asin" TEXT NOT NULL,
    "sellerSku" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "packingScanStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "batchId" TEXT,

    CONSTRAINT "Amazon_MissingOrders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Amazon_MissingOrders_userId_idx" ON "Amazon_MissingOrders"("userId");
CREATE INDEX IF NOT EXISTS "Amazon_MissingOrders_orderId_idx" ON "Amazon_MissingOrders"("orderId");
CREATE INDEX IF NOT EXISTS "Amazon_MissingOrders_awb_idx" ON "Amazon_MissingOrders"("awb");
CREATE INDEX IF NOT EXISTS "Amazon_MissingOrders_createdAt_idx" ON "Amazon_MissingOrders"("createdAt");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'Amazon_MissingOrders_userId_fkey'
    ) THEN
        ALTER TABLE "Amazon_MissingOrders"
            ADD CONSTRAINT "Amazon_MissingOrders_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
