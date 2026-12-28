-- CreateTable
CREATE TABLE IF NOT EXISTS "CourierExpense" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "courierPartner" TEXT NOT NULL,
    "orderNo" TEXT NOT NULL,
    "invoiceNo" TEXT,
    "trackingNo" TEXT,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL DEFAULT 'Manual',
    "preparedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierExpense_userId_idx" ON "CourierExpense"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierExpense_userId_date_idx" ON "CourierExpense"("userId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierExpense_userId_courierPartner_idx" ON "CourierExpense"("userId", "courierPartner");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierExpense_orderNo_idx" ON "CourierExpense"("orderNo");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'CourierExpense_userId_fkey'
    ) THEN
        ALTER TABLE "CourierExpense"
        ADD CONSTRAINT "CourierExpense_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
