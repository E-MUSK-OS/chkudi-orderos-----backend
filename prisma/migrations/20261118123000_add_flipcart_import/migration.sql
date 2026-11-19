-- CreateTable
CREATE TABLE IF NOT EXISTS "FlipcartImports" (
    "id" TEXT NOT NULL,
    "fsn" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "rackAddress" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlipcartImports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FlipcartImports_userId_idx" ON "FlipcartImports"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FlipcartImports_fsn_idx" ON "FlipcartImports"("fsn");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FlipcartImports_sku_idx" ON "FlipcartImports"("sku");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartImports_userId_fkey'
    ) THEN
        ALTER TABLE "FlipcartImports" ADD CONSTRAINT "FlipcartImports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
