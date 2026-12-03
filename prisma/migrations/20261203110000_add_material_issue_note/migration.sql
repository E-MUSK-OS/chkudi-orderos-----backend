-- CreateTable
CREATE TABLE "MaterialIssueNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "minNo" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT,
    "lotDetails" JSONB DEFAULT '[]',
    "refNo" TEXT,
    "refMaster" TEXT,
    "mioNo" TEXT,
    "partyId" TEXT,
    "partyName" TEXT,
    "partyMobile" TEXT,
    "partyAddress" TEXT,
    "partyGst" TEXT,
    "preparedBy" TEXT,
    "issuedBy" TEXT,
    "checkedBy" TEXT,
    "totalIssueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialIssueNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialIssueNoteItem" (
    "id" TEXT NOT NULL,
    "minId" TEXT NOT NULL,
    "itemNo" INTEGER NOT NULL DEFAULT 1,
    "materialId" TEXT,
    "sku" TEXT NOT NULL,
    "materialName" TEXT,
    "unit" TEXT DEFAULT 'Kg',
    "realStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "availableStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "partyAvailableStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "takaDetails" JSONB DEFAULT '[]',
    "assessment" JSONB DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaterialIssueNoteItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialIssueNote_userId_idx" ON "MaterialIssueNote"("userId");

-- CreateIndex
CREATE INDEX "MaterialIssueNote_minNo_idx" ON "MaterialIssueNote"("minNo");

-- CreateIndex
CREATE INDEX "MaterialIssueNote_issueDate_idx" ON "MaterialIssueNote"("issueDate");

-- CreateIndex
CREATE INDEX "MaterialIssueNote_department_idx" ON "MaterialIssueNote"("department");

-- CreateIndex
CREATE INDEX "MaterialIssueNote_partyName_idx" ON "MaterialIssueNote"("partyName");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialIssueNote_userId_minNo_key" ON "MaterialIssueNote"("userId", "minNo");

-- CreateIndex
CREATE INDEX "MaterialIssueNoteItem_minId_idx" ON "MaterialIssueNoteItem"("minId");

-- CreateIndex
CREATE INDEX "MaterialIssueNoteItem_sku_idx" ON "MaterialIssueNoteItem"("sku");

-- AddForeignKey
ALTER TABLE "MaterialIssueNote" ADD CONSTRAINT "MaterialIssueNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialIssueNote" ADD CONSTRAINT "MaterialIssueNote_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialIssueNoteItem" ADD CONSTRAINT "MaterialIssueNoteItem_minId_fkey" FOREIGN KEY ("minId") REFERENCES "MaterialIssueNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
