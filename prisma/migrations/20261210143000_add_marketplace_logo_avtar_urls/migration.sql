-- AlterTable
ALTER TABLE "MarketPlaceAllInfo"
  ADD COLUMN IF NOT EXISTS "logoUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "avtarUrl" TEXT;

-- Populate logoUrl/avtarUrl from existing /uploads/company-media/... values (only where not already set)
UPDATE "MarketPlaceAllInfo"
SET
  "logoUrl" = COALESCE("logoUrl", CASE WHEN "logo" LIKE '/uploads/company-media/%' THEN "logo" ELSE NULL END),
  "avtarUrl" = COALESCE("avtarUrl", CASE WHEN "avtar" LIKE '/uploads/company-media/%' THEN "avtar" ELSE NULL END)
WHERE ("logo" IS NOT NULL OR "avtar" IS NOT NULL);

-- Convert logo/avtar columns to NAS filesystem paths (/mnt/qnap-vms/company-media/...)
UPDATE "MarketPlaceAllInfo"
SET
  "logo" = CASE
    WHEN "logo" LIKE '/uploads/company-media/%' THEN REPLACE("logo", '/uploads/company-media/', '/mnt/qnap-vms/company-media/')
    ELSE "logo"
  END,
  "avtar" = CASE
    WHEN "avtar" LIKE '/uploads/company-media/%' THEN REPLACE("avtar", '/uploads/company-media/', '/mnt/qnap-vms/company-media/')
    ELSE "avtar"
  END
WHERE ("logo" LIKE '/uploads/company-media/%' OR "avtar" LIKE '/uploads/company-media/%');
