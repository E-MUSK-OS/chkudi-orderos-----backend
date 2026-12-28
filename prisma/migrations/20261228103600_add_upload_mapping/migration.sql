-- CreateTable
CREATE TABLE IF NOT EXISTS "UploadMapping" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "webstoreId" TEXT NOT NULL,
    "channelName" TEXT NOT NULL,
    "webStore" TEXT NOT NULL,
    "marketplaceSubSku" TEXT NOT NULL,
    "productSkus" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "isCombo" BOOLEAN NOT NULL DEFAULT false,
    "addDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "salesRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "wrongOrDefectiveReturnPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Live',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UploadMapping_userId_webstoreId_marketplaceSubSku_key" ON "UploadMapping"("userId", "webstoreId", "marketplaceSubSku");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UploadMapping_userId_idx" ON "UploadMapping"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UploadMapping_webstoreId_idx" ON "UploadMapping"("webstoreId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UploadMapping_marketplaceSubSku_idx" ON "UploadMapping"("marketplaceSubSku");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'UploadMapping_userId_fkey'
    ) THEN
        ALTER TABLE "UploadMapping"
        ADD CONSTRAINT "UploadMapping_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'UploadMapping_webstoreId_fkey'
    ) THEN
        ALTER TABLE "UploadMapping"
        ADD CONSTRAINT "UploadMapping_webstoreId_fkey"
        FOREIGN KEY ("webstoreId") REFERENCES "Webstore"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
