-- ============================================================================
-- Safe migration to rename Flipcart tables to Flipkart or create if not exists
-- ============================================================================

-- 1. RENAME EXISTING TABLES (Preserves all existing data, rows & columns)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'FlipcartImports') 
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'FlipkartImports') THEN
    ALTER TABLE "FlipcartImports" RENAME TO "FlipkartImports";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'FlipcartOrders') 
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'FlipkartOrders') THEN
    ALTER TABLE "FlipcartOrders" RENAME TO "FlipkartOrders";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'Flipcart_HistoryDropDown_ProcessBatch') 
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'Flipkart_HistoryDropDown_ProcessBatch') THEN
    ALTER TABLE "Flipcart_HistoryDropDown_ProcessBatch" RENAME TO "Flipkart_HistoryDropDown_ProcessBatch";
  END IF;
END $$;

-- 2. ENSURE TABLES EXIST (For brand-new database instances)
CREATE TABLE IF NOT EXISTS "FlipkartImports" (
    "id" TEXT NOT NULL,
    "fsn" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "rackAddress" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlipkartImports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Flipkart_HistoryDropDown_ProcessBatch" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT,
    "batchDate" TIMESTAMP(3) NOT NULL,
    "totalOrders" INTEGER NOT NULL DEFAULT 0,
    "pdfFileName" TEXT,
    "summary" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "shippingLabelsPdfPath" TEXT,
    "shippingLabelsPdfUrl" TEXT,
    "taxInvoicesPdfPath" TEXT,
    "taxInvoicesPdfUrl" TEXT,
    "originalPdfPath" TEXT,
    "originalPdfUrl" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Flipkart_HistoryDropDown_ProcessBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FlipkartOrders" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "awb" TEXT NOT NULL,
    "fsn" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "totalQuantity" INTEGER NOT NULL DEFAULT 1,
    "packingScanStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" TEXT NOT NULL,
    "batchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlipkartOrders_pkey" PRIMARY KEY ("id")
);

-- 3. RENAME OR ADD CONSTRAINTS SAFELY
DO $$
BEGIN
  -- Primary key constraints
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartImports_pkey') THEN
    ALTER TABLE "FlipkartImports" RENAME CONSTRAINT "FlipcartImports_pkey" TO "FlipkartImports_pkey";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartOrders_pkey') THEN
    ALTER TABLE "FlipkartOrders" RENAME CONSTRAINT "FlipcartOrders_pkey" TO "FlipkartOrders_pkey";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Flipcart_HistoryDropDown_ProcessBatch_pkey') THEN
    ALTER TABLE "Flipkart_HistoryDropDown_ProcessBatch" RENAME CONSTRAINT "Flipcart_HistoryDropDown_ProcessBatch_pkey" TO "Flipkart_HistoryDropDown_ProcessBatch_pkey";
  END IF;

  -- Foreign keys
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartImports_userId_fkey') THEN
    ALTER TABLE "FlipkartImports" RENAME CONSTRAINT "FlipcartImports_userId_fkey" TO "FlipkartImports_userId_fkey";
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipkartImports_userId_fkey') THEN
    ALTER TABLE "FlipkartImports" ADD CONSTRAINT "FlipkartImports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartOrders_userId_fkey') THEN
    ALTER TABLE "FlipkartOrders" RENAME CONSTRAINT "FlipcartOrders_userId_fkey" TO "FlipkartOrders_userId_fkey";
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipkartOrders_userId_fkey') THEN
    ALTER TABLE "FlipkartOrders" ADD CONSTRAINT "FlipkartOrders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartOrders_batchId_fkey') THEN
    ALTER TABLE "FlipkartOrders" RENAME CONSTRAINT "FlipcartOrders_batchId_fkey" TO "FlipkartOrders_batchId_fkey";
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FlipkartOrders_batchId_fkey') THEN
    ALTER TABLE "FlipkartOrders" ADD CONSTRAINT "FlipkartOrders_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Flipkart_HistoryDropDown_ProcessBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Flipcart_HistoryDropDown_ProcessBatch_userId_fkey') THEN
    ALTER TABLE "Flipkart_HistoryDropDown_ProcessBatch" RENAME CONSTRAINT "Flipcart_HistoryDropDown_ProcessBatch_userId_fkey" TO "Flipkart_HistoryDropDown_ProcessBatch_userId_fkey";
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Flipkart_HistoryDropDown_ProcessBatch_userId_fkey') THEN
    ALTER TABLE "Flipkart_HistoryDropDown_ProcessBatch" ADD CONSTRAINT "Flipkart_HistoryDropDown_ProcessBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. RENAME OR ADD INDEXES SAFELY
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartImports_userId_idx') THEN
    ALTER INDEX "FlipcartImports_userId_idx" RENAME TO "FlipkartImports_userId_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartImports_fsn_idx') THEN
    ALTER INDEX "FlipcartImports_fsn_idx" RENAME TO "FlipkartImports_fsn_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartImports_sku_idx') THEN
    ALTER INDEX "FlipcartImports_sku_idx" RENAME TO "FlipkartImports_sku_idx";
  END IF;

  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_userId_idx') THEN
    ALTER INDEX "FlipcartOrders_userId_idx" RENAME TO "FlipkartOrders_userId_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_batchId_idx') THEN
    ALTER INDEX "FlipcartOrders_batchId_idx" RENAME TO "FlipkartOrders_batchId_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_orderId_idx') THEN
    ALTER INDEX "FlipcartOrders_orderId_idx" RENAME TO "FlipkartOrders_orderId_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_awb_idx') THEN
    ALTER INDEX "FlipcartOrders_awb_idx" RENAME TO "FlipkartOrders_awb_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_packingScanStatus_idx') THEN
    ALTER INDEX "FlipcartOrders_packingScanStatus_idx" RENAME TO "FlipkartOrders_packingScanStatus_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_createdAt_idx') THEN
    ALTER INDEX "FlipcartOrders_createdAt_idx" RENAME TO "FlipkartOrders_createdAt_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'FlipcartOrders_expiresAt_idx') THEN
    ALTER INDEX "FlipcartOrders_expiresAt_idx" RENAME TO "FlipkartOrders_expiresAt_idx";
  END IF;

  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'Flipcart_HistoryDropDown_ProcessBatch_userId_idx') THEN
    ALTER INDEX "Flipcart_HistoryDropDown_ProcessBatch_userId_idx" RENAME TO "Flipkart_HistoryDropDown_ProcessBatch_userId_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'Flipcart_HistoryDropDown_ProcessBatch_batchDate_idx') THEN
    ALTER INDEX "Flipcart_HistoryDropDown_ProcessBatch_batchDate_idx" RENAME TO "Flipkart_HistoryDropDown_ProcessBatch_batchDate_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'Flipcart_HistoryDropDown_ProcessBatch_createdAt_idx') THEN
    ALTER INDEX "Flipcart_HistoryDropDown_ProcessBatch_createdAt_idx" RENAME TO "Flipkart_HistoryDropDown_ProcessBatch_createdAt_idx";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'Flipcart_HistoryDropDown_ProcessBatch_expiresAt_idx') THEN
    ALTER INDEX "Flipcart_HistoryDropDown_ProcessBatch_expiresAt_idx" RENAME TO "Flipkart_HistoryDropDown_ProcessBatch_expiresAt_idx";
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "FlipkartImports_userId_idx" ON "FlipkartImports"("userId");
CREATE INDEX IF NOT EXISTS "FlipkartImports_fsn_idx" ON "FlipkartImports"("fsn");
CREATE INDEX IF NOT EXISTS "FlipkartImports_sku_idx" ON "FlipkartImports"("sku");

CREATE INDEX IF NOT EXISTS "Flipkart_HistoryDropDown_ProcessBatch_userId_idx" ON "Flipkart_HistoryDropDown_ProcessBatch"("userId");
CREATE INDEX IF NOT EXISTS "Flipkart_HistoryDropDown_ProcessBatch_batchDate_idx" ON "Flipkart_HistoryDropDown_ProcessBatch"("batchDate");
CREATE INDEX IF NOT EXISTS "Flipkart_HistoryDropDown_ProcessBatch_createdAt_idx" ON "Flipkart_HistoryDropDown_ProcessBatch"("createdAt");
CREATE INDEX IF NOT EXISTS "Flipkart_HistoryDropDown_ProcessBatch_expiresAt_idx" ON "Flipkart_HistoryDropDown_ProcessBatch"("expiresAt");

CREATE INDEX IF NOT EXISTS "FlipkartOrders_userId_idx" ON "FlipkartOrders"("userId");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_batchId_idx" ON "FlipkartOrders"("batchId");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_orderId_idx" ON "FlipkartOrders"("orderId");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_awb_idx" ON "FlipkartOrders"("awb");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_packingScanStatus_idx" ON "FlipkartOrders"("packingScanStatus");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_createdAt_idx" ON "FlipkartOrders"("createdAt");
CREATE INDEX IF NOT EXISTS "FlipkartOrders_expiresAt_idx" ON "FlipkartOrders"("expiresAt");
