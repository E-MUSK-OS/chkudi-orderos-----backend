BEGIN;

CREATE TABLE IF NOT EXISTS "StockCountSession" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "staffUserId" TEXT NOT NULL,
  "warehouseId" TEXT,
  "warehouseName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "durationSeconds" INTEGER NOT NULL DEFAULT 0,
  "productsCounted" INTEGER NOT NULL DEFAULT 0,
  "totalUnitsCounted" INTEGER NOT NULL DEFAULT 0,
  "countedVariantIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockCountSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "StockCountSession_ownerId_status_idx"
ON "StockCountSession" ("ownerId", "status");

CREATE INDEX IF NOT EXISTS "StockCountSession_ownerId_startedAt_idx"
ON "StockCountSession" ("ownerId", "startedAt");

ALTER TABLE "StockCountSession" ADD COLUMN IF NOT EXISTS "variantTimings" JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS "StockVariationApproval" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "inventoryId" TEXT NOT NULL,
  "productVariantId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "sheetStock" INTEGER NOT NULL DEFAULT 0,
  "previousStock" INTEGER NOT NULL DEFAULT 0,
  "requestedStock" INTEGER NOT NULL DEFAULT 0,
  "difference" INTEGER NOT NULL DEFAULT 0,
  "variationThreshold" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockVariationApproval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "StockVariationApproval_ownerId_status_idx"
ON "StockVariationApproval" ("ownerId", "status");

CREATE INDEX IF NOT EXISTS "StockVariationApproval_inventoryId_status_idx"
ON "StockVariationApproval" ("inventoryId", "status");

COMMIT;
