-- Transactional migration: convert existing UserActivityLog createdAt to literal IST (+05:30)
-- and backfill expiresAt to 6:00 PM on the 7th IST day (matching AmazonProcessBatch).
BEGIN;

UPDATE "UserActivityLog"
SET
  "createdAt" = "createdAt" + INTERVAL '5 hours 30 minutes',
  "expiresAt" = date_trunc('day', "createdAt" + INTERVAL '5 hours 30 minutes') + INTERVAL '7 days' + TIME '18:00:00';

COMMIT;
