-- CreateTable (safe & idempotent, zero data loss)
CREATE TABLE IF NOT EXISTS "WhatsApp_Connections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "waUserId" TEXT NOT NULL,
    "waEmail" TEXT,
    "waPhone" TEXT,
    "waUsername" TEXT,
    "waFullName" TEXT NOT NULL,
    "waBusinessName" TEXT,
    "waRole" TEXT NOT NULL DEFAULT 'USER',
    "waToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsApp_Connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsApp_Connections_userId_key" ON "WhatsApp_Connections"("userId");
CREATE INDEX IF NOT EXISTS "WhatsApp_Connections_userId_idx" ON "WhatsApp_Connections"("userId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'WhatsApp_Connections_userId_fkey'
    ) THEN
        ALTER TABLE "WhatsApp_Connections"
            ADD CONSTRAINT "WhatsApp_Connections_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
