-- CreateTable (safe & idempotent, zero data loss)
CREATE TABLE IF NOT EXISTS "Marketing_Saas_Connections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "saasUserId" TEXT NOT NULL,
    "saasEmail" TEXT NOT NULL,
    "saasName" TEXT NOT NULL,
    "saasRole" TEXT NOT NULL DEFAULT 'USER',
    "saasToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Marketing_Saas_Connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Marketing_Saas_Connections_userId_key" ON "Marketing_Saas_Connections"("userId");
CREATE INDEX IF NOT EXISTS "Marketing_Saas_Connections_userId_idx" ON "Marketing_Saas_Connections"("userId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'Marketing_Saas_Connections_userId_fkey'
    ) THEN
        ALTER TABLE "Marketing_Saas_Connections"
            ADD CONSTRAINT "Marketing_Saas_Connections_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
