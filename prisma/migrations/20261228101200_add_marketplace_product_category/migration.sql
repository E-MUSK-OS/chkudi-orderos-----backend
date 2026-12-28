-- CreateTable
CREATE TABLE IF NOT EXISTS "MarketplaceProductCategory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplaceName" TEXT NOT NULL,
    "marketplaceCategoryName" TEXT NOT NULL,
    "productCategory" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceProductCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MarketplaceProductCategory_userId_idx" ON "MarketplaceProductCategory"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MarketplaceProductCategory_userId_marketplaceName_idx" ON "MarketplaceProductCategory"("userId", "marketplaceName");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'MarketplaceProductCategory_userId_fkey'
    ) THEN
        ALTER TABLE "MarketplaceProductCategory"
        ADD CONSTRAINT "MarketplaceProductCategory_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
