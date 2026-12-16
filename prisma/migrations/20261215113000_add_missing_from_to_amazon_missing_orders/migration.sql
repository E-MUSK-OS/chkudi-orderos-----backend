-- Safe additive migration: add missingFrom column to Amazon_MissingOrders without data loss
ALTER TABLE "Amazon_MissingOrders"
ADD COLUMN IF NOT EXISTS "missingFrom" TEXT NOT NULL DEFAULT 'Database';
