-- AlterTable
ALTER TABLE "ProductInventory" ADD COLUMN IF NOT EXISTS "totalStock" INTEGER NOT NULL DEFAULT 0;

-- Backfill existing rows with their current availableStock so no existing baseline is lost
UPDATE "ProductInventory"
SET "totalStock" = "availableStock"
WHERE "totalStock" = 0 AND "availableStock" > 0;
