-- CreateTable
CREATE TABLE IF NOT EXISTS "ProductTaxClass" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "vat" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cst" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cstFormC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "additionalTax" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gst" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "state" TEXT NOT NULL DEFAULT 'Gujarat',
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductTaxClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ServiceTds" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" INTEGER NOT NULL DEFAULT 0,
    "nameOfService" TEXT NOT NULL,
    "tdsRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tdsSection" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceTds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductTaxClass_userId_isDeleted_idx" ON "ProductTaxClass"("userId", "isDeleted");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductTaxClass_userId_code_idx" ON "ProductTaxClass"("userId", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ServiceTds_userId_isDeleted_idx" ON "ServiceTds"("userId", "isDeleted");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ServiceTds_userId_code_idx" ON "ServiceTds"("userId", "code");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ProductTaxClass_userId_fkey'
    ) THEN
        ALTER TABLE "ProductTaxClass"
        ADD CONSTRAINT "ProductTaxClass_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ServiceTds_userId_fkey'
    ) THEN
        ALTER TABLE "ServiceTds"
        ADD CONSTRAINT "ServiceTds_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
