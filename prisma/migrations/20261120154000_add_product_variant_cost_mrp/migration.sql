-- AlterTable: Add cost and mrp to ProductVariant safely without affecting existing data
ALTER TABLE "ProductVariant" ADD COLUMN IF NOT EXISTS "cost" DOUBLE PRECISION DEFAULT 0;
ALTER TABLE "ProductVariant" ADD COLUMN IF NOT EXISTS "mrp" DOUBLE PRECISION DEFAULT 0;
