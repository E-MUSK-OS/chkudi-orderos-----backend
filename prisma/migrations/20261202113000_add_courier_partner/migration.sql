-- CreateTable
CREATE TABLE IF NOT EXISTS "CourierPartner" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "logo" TEXT,
    "dor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freeTrackingNo" INTEGER NOT NULL DEFAULT 0,
    "servicePriority" INTEGER NOT NULL DEFAULT 0,
    "isTrackingNoRequired" BOOLEAN NOT NULL DEFAULT false,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourierPartner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourierTrackingNumber" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courierPartnerId" TEXT NOT NULL,
    "trackingNo" TEXT NOT NULL,
    "isUsed" BOOLEAN NOT NULL DEFAULT false,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierTrackingNumber_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierPartner_userId_isDeleted_idx" ON "CourierPartner"("userId", "isDeleted");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierPartner_userId_code_idx" ON "CourierPartner"("userId", "code");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CourierTrackingNumber_courierPartnerId_trackingNo_key" ON "CourierTrackingNumber"("courierPartnerId", "trackingNo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourierTrackingNumber_userId_courierPartnerId_isUsed_idx" ON "CourierTrackingNumber"("userId", "courierPartnerId", "isUsed");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'CourierTrackingNumber_courierPartnerId_fkey'
    ) THEN
        ALTER TABLE "CourierTrackingNumber"
        ADD CONSTRAINT "CourierTrackingNumber_courierPartnerId_fkey"
        FOREIGN KEY ("courierPartnerId") REFERENCES "CourierPartner"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
