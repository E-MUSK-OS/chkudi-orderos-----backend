-- CreateTable
CREATE TABLE "RemnantOutwardItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "basketId" TEXT NOT NULL,
    "inwardItemId" TEXT,
    "materialId" TEXT,
    "sku" TEXT NOT NULL,
    "unit" TEXT DEFAULT 'MTR',
    "source" TEXT NOT NULL DEFAULT 'Direct',
    "refNo" TEXT,
    "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "checkedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemnantOutwardItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RemnantOutwardItem_userId_idx" ON "RemnantOutwardItem"("userId");

-- CreateIndex
CREATE INDEX "RemnantOutwardItem_basketId_idx" ON "RemnantOutwardItem"("basketId");

-- CreateIndex
CREATE INDEX "RemnantOutwardItem_sku_idx" ON "RemnantOutwardItem"("sku");

-- CreateIndex
CREATE INDEX "RemnantOutwardItem_source_idx" ON "RemnantOutwardItem"("source");

-- AddForeignKey
ALTER TABLE "RemnantOutwardItem" ADD CONSTRAINT "RemnantOutwardItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemnantOutwardItem" ADD CONSTRAINT "RemnantOutwardItem_basketId_fkey" FOREIGN KEY ("basketId") REFERENCES "RemnantBasket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
