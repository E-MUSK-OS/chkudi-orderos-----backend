-- Safe additive migration: add packingScannedAt to VMSScan without modifying existing records
ALTER TABLE "VMSScan" ADD COLUMN IF NOT EXISTS "packingScannedAt" TIMESTAMP(3);
