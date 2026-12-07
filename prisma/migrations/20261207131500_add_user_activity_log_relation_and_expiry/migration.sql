-- AlterTable: Add expiresAt (7-day expiry) safely without data loss
ALTER TABLE "UserActivityLog"
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '7 days');

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserActivityLog_expiresAt_idx" ON "UserActivityLog"("expiresAt");

-- AddForeignKey safely if not exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UserActivityLog_workspaceId_fkey'
  ) THEN
    ALTER TABLE "UserActivityLog"
      ADD CONSTRAINT "UserActivityLog_workspaceId_fkey"
      FOREIGN KEY ("workspaceId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
