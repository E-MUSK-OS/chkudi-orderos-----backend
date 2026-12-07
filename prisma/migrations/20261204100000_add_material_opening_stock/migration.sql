-- CreateTable
CREATE TABLE "MaterialOpeningStock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "materialId" TEXT,
    "variantId" TEXT,
    "sku" TEXT NOT NULL,
    "manufacturingGroup" TEXT DEFAULT 'General',
    "detailType" TEXT DEFAULT 'Pcs',
    "openingStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" TEXT DEFAULT 'Pcs',
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "details" JSONB DEFAULT '[]',
    "checkedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialOpeningStock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialOpeningStock_userId_idx" ON "MaterialOpeningStock"("userId");

-- CreateIndex
CREATE INDEX "MaterialOpeningStock_manufacturingGroup_idx" ON "MaterialOpeningStock"("manufacturingGroup");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialOpeningStock_userId_sku_key" ON "MaterialOpeningStock"("userId", "sku");

-- AddForeignKey
ALTER TABLE "MaterialOpeningStock" ADD CONSTRAINT "MaterialOpeningStock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
