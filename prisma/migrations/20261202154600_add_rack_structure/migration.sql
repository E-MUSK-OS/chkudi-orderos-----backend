-- Additive migration: RackStructure table (zero data loss)
CREATE TABLE IF NOT EXISTS "RackStructure" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" INTEGER NOT NULL DEFAULT 0,
    "rackAddress" TEXT NOT NULL,
    "capacity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RackStructure_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RackStructure_userId_isDeleted_idx" ON "RackStructure"("userId", "isDeleted");
CREATE INDEX IF NOT EXISTS "RackStructure_userId_rackAddress_idx" ON "RackStructure"("userId", "rackAddress");
CREATE INDEX IF NOT EXISTS "RackStructure_userId_code_idx" ON "RackStructure"("userId", "code");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'RackStructure_userId_fkey'
    ) THEN
        ALTER TABLE "RackStructure"
        ADD CONSTRAINT "RackStructure_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
