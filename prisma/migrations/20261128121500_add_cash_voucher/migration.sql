CREATE TABLE IF NOT EXISTS "CashVoucher" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "voucherNo" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "cashBookId" TEXT,
    "cashBookName" TEXT NOT NULL,
    "partyId" TEXT,
    "partyName" TEXT NOT NULL,
    "accountCode" TEXT,
    "outstandingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "address" TEXT,
    "groupName" TEXT,
    "refNo" TEXT,
    "narration" TEXT,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openingPayment" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "preparedBy" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashVoucher_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CashVoucher_userId_isDeleted_idx" ON "CashVoucher"("userId", "isDeleted");
CREATE INDEX IF NOT EXISTS "CashVoucher_userId_date_idx" ON "CashVoucher"("userId", "date");
CREATE INDEX IF NOT EXISTS "CashVoucher_userId_entryType_idx" ON "CashVoucher"("userId", "entryType");
CREATE INDEX IF NOT EXISTS "CashVoucher_userId_partyId_idx" ON "CashVoucher"("userId", "partyId");
CREATE INDEX IF NOT EXISTS "CashVoucher_userId_cashBookName_idx" ON "CashVoucher"("userId", "cashBookName");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CashVoucher_userId_fkey') THEN
        ALTER TABLE "CashVoucher" ADD CONSTRAINT "CashVoucher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CashVoucher_partyId_fkey') THEN
        ALTER TABLE "CashVoucher" ADD CONSTRAINT "CashVoucher_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
