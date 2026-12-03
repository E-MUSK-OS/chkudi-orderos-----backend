-- CreateTable
CREATE TABLE "QualityCheck" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "qcNo" TEXT NOT NULL,
    "qcDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "source" TEXT NOT NULL DEFAULT 'Purchase',
    "sourceId" TEXT,
    "takaNo" TEXT NOT NULL,
    "barcode" TEXT,
    "materialId" TEXT,
    "sku" TEXT NOT NULL,
    "color" TEXT,
    "category" TEXT DEFAULT 'Fabric',
    "unit" TEXT DEFAULT 'MTR',
    "partyName" TEXT,
    "refNo" TEXT,
    "refDate" TIMESTAMP(3),
    "qcType" TEXT NOT NULL DEFAULT 'Reduce',
    "originalQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "originalRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "passedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "failedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rejectQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "finalRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "width" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gsm" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "splitDetails" JSONB DEFAULT '[]',
    "preparedBy" TEXT,
    "checkedBy" TEXT,
    "remarks" TEXT,
    "isIssued" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QualityCheck_userId_idx" ON "QualityCheck"("userId");

-- CreateIndex
CREATE INDEX "QualityCheck_status_idx" ON "QualityCheck"("status");

-- CreateIndex
CREATE INDEX "QualityCheck_source_idx" ON "QualityCheck"("source");

-- CreateIndex
CREATE INDEX "QualityCheck_takaNo_idx" ON "QualityCheck"("takaNo");

-- CreateIndex
CREATE INDEX "QualityCheck_refNo_idx" ON "QualityCheck"("refNo");

-- CreateIndex
CREATE INDEX "QualityCheck_qcDate_idx" ON "QualityCheck"("qcDate");

-- CreateIndex
CREATE UNIQUE INDEX "QualityCheck_userId_qcNo_key" ON "QualityCheck"("userId", "qcNo");

-- AddForeignKey
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
