CREATE TABLE IF NOT EXISTS "JournalVoucher" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "voucherNo" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "creditAccountId" TEXT,
    "creditAccountName" TEXT NOT NULL,
    "debitAccountId" TEXT,
    "debitAccountName" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "narration" TEXT,
    "refNo" TEXT,
    "preparedBy" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalVoucher_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "JournalVoucher_userId_isDeleted_idx" ON "JournalVoucher"("userId", "isDeleted");
CREATE INDEX IF NOT EXISTS "JournalVoucher_userId_date_idx" ON "JournalVoucher"("userId", "date");
CREATE INDEX IF NOT EXISTS "JournalVoucher_userId_creditAccountId_idx" ON "JournalVoucher"("userId", "creditAccountId");
CREATE INDEX IF NOT EXISTS "JournalVoucher_userId_debitAccountId_idx" ON "JournalVoucher"("userId", "debitAccountId");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalVoucher_userId_fkey') THEN
        ALTER TABLE "JournalVoucher" ADD CONSTRAINT "JournalVoucher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalVoucher_creditAccountId_fkey') THEN
        ALTER TABLE "JournalVoucher" ADD CONSTRAINT "JournalVoucher_creditAccountId_fkey" FOREIGN KEY ("creditAccountId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalVoucher_debitAccountId_fkey') THEN
        ALTER TABLE "JournalVoucher" ADD CONSTRAINT "JournalVoucher_debitAccountId_fkey" FOREIGN KEY ("debitAccountId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
