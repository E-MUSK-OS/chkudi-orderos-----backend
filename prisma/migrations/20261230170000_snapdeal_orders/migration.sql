BEGIN;
SET LOCAL lock_timeout = '5s';
-- AlterTable
ALTER TABLE "SnapdealOrderData" ADD COLUMN     "centreCode" TEXT,
ADD COLUMN     "courierCode" TEXT,
ADD COLUMN     "shippedDate" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "SnapdealOrderItemData" ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "cancelled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "completed" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "siStatusCode" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SnapdealSyncLog" ADD COLUMN     "orderProgress" JSONB;

-- CreateTable
CREATE TABLE "SnapdealOrderPoll" (
    "grantId" TEXT NOT NULL,
    "intervalMinutes" INTEGER,
    "nextRunAt" TIMESTAMPTZ(3),
    "leaseUntil" TIMESTAMPTZ(3),
    "leaseOwner" TEXT,
    "cursors" JSONB NOT NULL DEFAULT '{}',
    "notificationPending" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SnapdealOrderPoll_pkey" PRIMARY KEY ("grantId")
);

-- CreateIndex
CREATE INDEX "SnapdealOrderPoll_nextRunAt_idx" ON "SnapdealOrderPoll"("nextRunAt");

-- AddForeignKey
ALTER TABLE "SnapdealOrderPoll" ADD CONSTRAINT "SnapdealOrderPoll_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "SnapdealConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SnapdealOrderPoll" ADD CONSTRAINT "sd_poll_interval" CHECK ("intervalMinutes" BETWEEN 1 AND 1440);
COMMIT;
