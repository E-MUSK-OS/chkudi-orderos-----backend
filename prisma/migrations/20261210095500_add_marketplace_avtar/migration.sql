-- AlterTable
ALTER TABLE "MarketPlaceAllInfo" ADD COLUMN IF NOT EXISTS "avtar" TEXT;

-- AlterTable
ALTER TABLE "Webstore" ADD COLUMN IF NOT EXISTS "marketplaceAvtar" TEXT;
