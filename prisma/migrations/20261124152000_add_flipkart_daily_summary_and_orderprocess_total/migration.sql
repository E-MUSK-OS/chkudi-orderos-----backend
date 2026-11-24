-- CreateTable
CREATE TABLE IF NOT EXISTS "Flipkart_Dailly_Order_Summary" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "totalOrders" INTEGER NOT NULL DEFAULT 0,
    "scannedOrders" INTEGER NOT NULL DEFAULT 0,
    "pendingOrders" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Flipkart_Dailly_Order_Summary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderProcess_Total_Orders" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL,
    "totalOrders" INTEGER NOT NULL DEFAULT 0,
    "scannedOrders" INTEGER NOT NULL DEFAULT 0,
    "pendingOrders" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderProcess_Total_Orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Flipkart_Dailly_Order_Summary_userId_date_key" ON "Flipkart_Dailly_Order_Summary"("userId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Flipkart_Dailly_Order_Summary_userId_idx" ON "Flipkart_Dailly_Order_Summary"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Flipkart_Dailly_Order_Summary_date_idx" ON "Flipkart_Dailly_Order_Summary"("date");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OrderProcess_Total_Orders_userId_date_marketplace_key" ON "OrderProcess_Total_Orders"("userId", "date", "marketplace");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderProcess_Total_Orders_userId_idx" ON "OrderProcess_Total_Orders"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderProcess_Total_Orders_date_idx" ON "OrderProcess_Total_Orders"("date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderProcess_Total_Orders_marketplace_idx" ON "OrderProcess_Total_Orders"("marketplace");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Flipkart_Dailly_Order_Summary_userId_fkey'
  ) THEN
    ALTER TABLE "Flipkart_Dailly_Order_Summary" ADD CONSTRAINT "Flipkart_Dailly_Order_Summary_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'OrderProcess_Total_Orders_userId_fkey'
  ) THEN
    ALTER TABLE "OrderProcess_Total_Orders" ADD CONSTRAINT "OrderProcess_Total_Orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
