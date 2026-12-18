BEGIN;
CREATE TABLE "VendorPoLink" (
  "storeId" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "vendorCode" TEXT NOT NULL,
  "autoSync" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "VendorPoLink_userId_accountId_vendorCode_key"
  ON "VendorPoLink" ("userId", "accountId", "vendorCode");
ALTER TABLE "RequestedPO"
  ADD COLUMN "vendorAccountId" TEXT,
  ADD COLUMN "vendorCode" TEXT,
  ADD COLUMN "amazonState" TEXT,
  ADD COLUMN "amazonRevision" TEXT;
CREATE UNIQUE INDEX "RequestedPO_userId_vendorAccountId_poNumber_key"
  ON "RequestedPO" ("userId", "vendorAccountId", "poNumber");
COMMIT;
