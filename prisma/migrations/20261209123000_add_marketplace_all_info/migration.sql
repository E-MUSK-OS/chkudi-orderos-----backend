-- CreateTable
CREATE TABLE IF NOT EXISTS "MarketPlaceAllInfo" (
    "id" TEXT NOT NULL,
    "marketplacename" TEXT NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "logo" TEXT,
    "billTo" TEXT,
    "address1" TEXT,
    "address2" TEXT,
    "city" TEXT,
    "pincode" TEXT,
    "state" TEXT,
    "gst" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketPlaceAllInfo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "MarketPlaceAllInfo_marketplacename_key" ON "MarketPlaceAllInfo"("marketplacename");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MarketPlaceAllInfo_displayOrder_idx" ON "MarketPlaceAllInfo"("displayOrder");
