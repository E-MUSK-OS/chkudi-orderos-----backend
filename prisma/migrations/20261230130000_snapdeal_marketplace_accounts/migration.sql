BEGIN;
-- AlterTable
ALTER TABLE "SnapdealAttempt" ADD COLUMN     "accountUpdatedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "marketplaceAccountId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "SnapdealConnection" ADD COLUMN     "marketplaceAccountId" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "SnapdealAttempt_marketplaceAccountId_idx" ON "SnapdealAttempt"("marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "SnapdealConnection_marketplaceAccountId_key" ON "SnapdealConnection"("marketplaceAccountId");

-- AddForeignKey
ALTER TABLE "SnapdealAttempt" ADD CONSTRAINT "SnapdealAttempt_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SnapdealConnection" ADD CONSTRAINT "SnapdealConnection_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Make Snapdeal available in Profile > Add Marketplace.
INSERT INTO "Marketplace" ("id", "marketplaceName", "marketplaceCode", "displayOrder", "updatedAt")
VALUES ('marketplace_snapdeal', 'Snapdeal', 'SNAPDEAL', 4, CURRENT_TIMESTAMP)
ON CONFLICT ("marketplaceCode") DO NOTHING;

COMMIT;
