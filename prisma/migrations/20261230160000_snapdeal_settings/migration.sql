BEGIN;
SET LOCAL lock_timeout = '5s';
-- AlterTable
ALTER TABLE "SnapdealProductMapping" ADD COLUMN     "inventoryCheckedAt" TIMESTAMPTZ(3),
ADD COLUMN     "pricingCheckedAt" TIMESTAMPTZ(3),
ADD COLUMN     "remoteInventory" INTEGER,
ADD COLUMN     "remoteMrp" DECIMAL(21,2),
ADD COLUMN     "remoteSellingPrice" DECIMAL(21,2);

-- AlterTable
ALTER TABLE "SnapdealSyncLog" ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "grantId" TEXT,
ADD COLUMN     "httpStatus" INTEGER,
ADD COLUMN     "unlinked" INTEGER NOT NULL DEFAULT 0;

COMMIT;
