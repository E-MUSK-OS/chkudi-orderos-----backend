-- CreateTable
CREATE TABLE "RemnantBasket" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "basketName" TEXT NOT NULL,
    "basketGroup" TEXT NOT NULL DEFAULT 'Basket-001',
    "rackNo" TEXT DEFAULT 'R-01',
    "barcode" TEXT NOT NULL,
    "isFull" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemnantBasket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemnantInwardItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "basketId" TEXT NOT NULL,
    "materialId" TEXT,
    "sku" TEXT NOT NULL,
    "unit" TEXT DEFAULT 'MTR',
    "source" TEXT NOT NULL DEFAULT 'CPLR',
    "refNo" TEXT,
    "qty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemnantInwardItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RemnantBasket_userId_idx" ON "RemnantBasket"("userId");

-- CreateIndex
CREATE INDEX "RemnantBasket_barcode_idx" ON "RemnantBasket"("barcode");

-- CreateIndex
CREATE UNIQUE INDEX "RemnantBasket_userId_basketName_key" ON "RemnantBasket"("userId", "basketName");

-- CreateIndex
CREATE INDEX "RemnantInwardItem_userId_idx" ON "RemnantInwardItem"("userId");

-- CreateIndex
CREATE INDEX "RemnantInwardItem_basketId_idx" ON "RemnantInwardItem"("basketId");

-- CreateIndex
CREATE INDEX "RemnantInwardItem_sku_idx" ON "RemnantInwardItem"("sku");

-- CreateIndex
CREATE INDEX "RemnantInwardItem_source_idx" ON "RemnantInwardItem"("source");

-- AddForeignKey
ALTER TABLE "RemnantBasket" ADD CONSTRAINT "RemnantBasket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemnantInwardItem" ADD CONSTRAINT "RemnantInwardItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemnantInwardItem" ADD CONSTRAINT "RemnantInwardItem_basketId_fkey" FOREIGN KEY ("basketId") REFERENCES "RemnantBasket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
