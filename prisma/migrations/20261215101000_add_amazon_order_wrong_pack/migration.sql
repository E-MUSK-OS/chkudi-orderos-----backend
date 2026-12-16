-- AlterTable (additive only, default false, zero data loss)
ALTER TABLE "amazon_orders" ADD COLUMN IF NOT EXISTS "wrongPack" BOOLEAN NOT NULL DEFAULT false;
