-- CreateTable
CREATE TABLE "StockAssessment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assessmentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "partyId" TEXT,
    "partyName" TEXT NOT NULL,
    "materialId" TEXT,
    "variantId" TEXT,
    "sku" TEXT NOT NULL,
    "unit" TEXT DEFAULT 'MTR',
    "department" TEXT,
    "refNo" TEXT,
    "availableStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "realStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Accepted',
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockAssessment_userId_idx" ON "StockAssessment"("userId");

-- CreateIndex
CREATE INDEX "StockAssessment_status_idx" ON "StockAssessment"("status");

-- CreateIndex
CREATE INDEX "StockAssessment_assessmentDate_idx" ON "StockAssessment"("assessmentDate");

-- CreateIndex
CREATE INDEX "StockAssessment_partyName_idx" ON "StockAssessment"("partyName");

-- AddForeignKey
ALTER TABLE "StockAssessment" ADD CONSTRAINT "StockAssessment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
