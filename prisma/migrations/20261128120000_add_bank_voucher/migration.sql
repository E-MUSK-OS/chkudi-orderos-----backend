CREATE TABLE IF NOT EXISTS "BankVoucher" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "voucherNo" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "bankBookId" TEXT,
    "bankBookName" TEXT NOT NULL,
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
    "transactionType" TEXT,
    "transactionNo" TEXT,
    "transactionDate" TIMESTAMP(3),
    "bankName" TEXT,
    "beneficiary" TEXT,
    "expenseOnTransaction" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "preparedBy" TEXT,
    "salaryReportBatchId" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankVoucher_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BankVoucher_userId_isDeleted_idx" ON "BankVoucher"("userId", "isDeleted");
CREATE INDEX IF NOT EXISTS "BankVoucher_userId_date_idx" ON "BankVoucher"("userId", "date");
CREATE INDEX IF NOT EXISTS "BankVoucher_userId_entryType_idx" ON "BankVoucher"("userId", "entryType");
CREATE INDEX IF NOT EXISTS "BankVoucher_userId_partyId_idx" ON "BankVoucher"("userId", "partyId");
CREATE INDEX IF NOT EXISTS "BankVoucher_userId_bankBookName_idx" ON "BankVoucher"("userId", "bankBookName");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BankVoucher_userId_fkey') THEN
        ALTER TABLE "BankVoucher" ADD CONSTRAINT "BankVoucher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BankVoucher_partyId_fkey') THEN
        ALTER TABLE "BankVoucher" ADD CONSTRAINT "BankVoucher_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
