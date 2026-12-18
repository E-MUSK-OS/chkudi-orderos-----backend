CREATE TABLE "VendorSales" (
  "accountId" TEXT NOT NULL REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "day" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reportId" TEXT,
  "rows" JSONB,
  "syncedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "message" TEXT,
  PRIMARY KEY ("accountId", "day")
);
CREATE INDEX "VendorSales_status_updatedAt_idx" ON "VendorSales" ("status", "updatedAt");
