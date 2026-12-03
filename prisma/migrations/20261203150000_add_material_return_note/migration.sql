-- CreateTable
CREATE TABLE "MaterialReturnNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mrnNo" TEXT NOT NULL,
    "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT,
    "lotDetails" JSONB DEFAULT '[]',
    "partyId" TEXT,
    "partyName" TEXT,
    "partyMobile" TEXT,
    "partyAddress" TEXT,
    "partyGst" TEXT,
    "preparedBy" TEXT,
    "checkedBy" TEXT,
    "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialReturnNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialReturnNoteItem" (
    "id" TEXT NOT NULL,
    "mrnId" TEXT NOT NULL,
    "itemNo" INTEGER NOT NULL DEFAULT 1,
    "materialId" TEXT,
    "sku" TEXT NOT NULL,
    "materialName" TEXT,
    "unit" TEXT DEFAULT 'Kg',
    "issuedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "returnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "width" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gsm" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "takaDetails" JSONB DEFAULT '[]',
    "basketDetails" JSONB DEFAULT '[]',
    "basketEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialReturnNoteItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialReturnNote_userId_idx" ON "MaterialReturnNote"("userId");

-- CreateIndex
CREATE INDEX "MaterialReturnNote_mrnNo_idx" ON "MaterialReturnNote"("mrnNo");

-- CreateIndex
CREATE INDEX "MaterialReturnNote_returnDate_idx" ON "MaterialReturnNote"("returnDate");

-- CreateIndex
CREATE INDEX "MaterialReturnNote_department_idx" ON "MaterialReturnNote"("department");

-- CreateIndex
CREATE INDEX "MaterialReturnNote_partyName_idx" ON "MaterialReturnNote"("partyName");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialReturnNote_userId_mrnNo_key" ON "MaterialReturnNote"("userId", "mrnNo");

-- CreateIndex
CREATE INDEX "MaterialReturnNoteItem_mrnId_idx" ON "MaterialReturnNoteItem"("mrnId");

-- CreateIndex
CREATE INDEX "MaterialReturnNoteItem_sku_idx" ON "MaterialReturnNoteItem"("sku");

-- AddForeignKey
ALTER TABLE "MaterialReturnNote" ADD CONSTRAINT "MaterialReturnNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialReturnNote" ADD CONSTRAINT "MaterialReturnNote_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialReturnNoteItem" ADD CONSTRAINT "MaterialReturnNoteItem_mrnId_fkey" FOREIGN KEY ("mrnId") REFERENCES "MaterialReturnNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
