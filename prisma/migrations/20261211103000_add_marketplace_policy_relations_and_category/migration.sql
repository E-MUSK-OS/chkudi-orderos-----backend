-- Safe, idempotent migration for MarketplacePolicy with category and relations to User & MarketPlaceAllInfo

-- 1. Create table if it does not already exist (no data loss for existing raw-created tables)
CREATE TABLE IF NOT EXISTS "MarketplacePolicy" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketPlaceInfoId" TEXT,
    "code" TEXT NOT NULL DEFAULT '1',
    "marketplaceName" TEXT NOT NULL,
    "category" TEXT,
    "zonalShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "localShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "nationalShippingCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxOnShipping" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pgCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxOnPg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fullfillmentCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxOnFullfillment" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "otherCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxOnOther" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paymentDueDuration" INTEGER NOT NULL DEFAULT 0,
    "returnPendingDues" INTEGER NOT NULL DEFAULT 0,
    "paymentSchedule" INTEGER NOT NULL DEFAULT 0,
    "claimReturnDeliveredDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "claimRtoDispatchedDays" INTEGER NOT NULL DEFAULT 0,
    "claimBuyerReturnApproveDays" INTEGER NOT NULL DEFAULT 0,
    "commissionStructures" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplacePolicy_pkey" PRIMARY KEY ("id")
);

-- 2. Add new columns safely if table already existed
ALTER TABLE "MarketplacePolicy" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "MarketplacePolicy" ADD COLUMN IF NOT EXISTS "marketPlaceInfoId" TEXT;

-- 3. Backfill marketPlaceInfoId for existing records by matching marketplaceName
UPDATE "MarketplacePolicy" AS mp
SET "marketPlaceInfoId" = mpi."id"
FROM "MarketPlaceAllInfo" AS mpi
WHERE mp."marketPlaceInfoId" IS NULL
  AND LOWER(TRIM(mp."marketplaceName")) = LOWER(TRIM(mpi."marketplacename"));

-- 4. Indexes
CREATE INDEX IF NOT EXISTS "MarketplacePolicy_userId_idx" ON "MarketplacePolicy"("userId");
CREATE INDEX IF NOT EXISTS "MarketplacePolicy_marketPlaceInfoId_idx" ON "MarketplacePolicy"("marketPlaceInfoId");
CREATE INDEX IF NOT EXISTS "MarketplacePolicy_marketplaceName_idx" ON "MarketplacePolicy"("marketplaceName");

-- 5. Foreign keys (guarded so existing valid rows link cleanly without duplicate constraint errors)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MarketplacePolicy_userId_fkey'
  ) THEN
    ALTER TABLE "MarketplacePolicy"
      ADD CONSTRAINT "MarketplacePolicy_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MarketplacePolicy_marketPlaceInfoId_fkey'
  ) THEN
    ALTER TABLE "MarketplacePolicy"
      ADD CONSTRAINT "MarketplacePolicy_marketPlaceInfoId_fkey"
      FOREIGN KEY ("marketPlaceInfoId") REFERENCES "MarketPlaceAllInfo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
