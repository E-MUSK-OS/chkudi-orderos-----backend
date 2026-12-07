-- CreateTable
CREATE TABLE "ProductOpeningStock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT,
    "sku" TEXT NOT NULL,
    "masterSku" TEXT,
    "productName" TEXT,
    "category" TEXT,
    "sizeList" TEXT,
    "imageUrl" TEXT,
    "openingStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openingRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "marketplace" TEXT,
    "label" TEXT,
    "companyName" TEXT,
    "brandName" TEXT,
    "sizeDetails" JSONB DEFAULT '[]',
    "checkedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductOpeningStock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductOpeningStock_userId_idx" ON "ProductOpeningStock"("userId");

-- CreateIndex
CREATE INDEX "ProductOpeningStock_category_idx" ON "ProductOpeningStock"("category");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOpeningStock_userId_sku_key" ON "ProductOpeningStock"("userId", "sku");

-- AddForeignKey
ALTER TABLE "ProductOpeningStock" ADD CONSTRAINT "ProductOpeningStock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
