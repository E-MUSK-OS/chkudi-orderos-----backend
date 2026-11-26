-- Strictly additive migration for Remember Me & Server-Side Auth Sessions.
-- Zero existing tables, columns, or data are modified or dropped.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "UserSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authMethod" TEXT NOT NULL DEFAULT 'PASSWORD',
    "stepUpVerifiedAt" TIMESTAMP(3),
    "userAgentHash" VARCHAR(64),
    "ipTruncated" VARCHAR(45),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RememberMeToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "selector" VARCHAR(64) NOT NULL,
    "validatorHash" VARCHAR(64) NOT NULL,
    "familyId" VARCHAR(64) NOT NULL,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "previousSelector" VARCHAR(64),
    "previousValidatorHash" VARCHAR(64),
    "rotatedAt" TIMESTAMP(3),
    "deviceLabel" VARCHAR(120),
    "userAgent" VARCHAR(255),
    "userAgentHash" VARCHAR(64),
    "ipTruncated" VARCHAR(45),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idleExpiresAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" VARCHAR(64),

    CONSTRAINT "RememberMeToken_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "UserSession_userId_revokedAt_idx" ON "UserSession"("userId", "revokedAt");
CREATE INDEX IF NOT EXISTS "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

CREATE UNIQUE INDEX IF NOT EXISTS "RememberMeToken_selector_key" ON "RememberMeToken"("selector");
CREATE INDEX IF NOT EXISTS "RememberMeToken_userId_revokedAt_idx" ON "RememberMeToken"("userId", "revokedAt");
CREATE INDEX IF NOT EXISTS "RememberMeToken_familyId_idx" ON "RememberMeToken"("familyId");
CREATE INDEX IF NOT EXISTS "RememberMeToken_previousSelector_idx" ON "RememberMeToken"("previousSelector");
CREATE INDEX IF NOT EXISTS "RememberMeToken_expiresAt_idx" ON "RememberMeToken"("expiresAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'UserSession_userId_fkey'
    ) THEN
        ALTER TABLE "UserSession"
            ADD CONSTRAINT "UserSession_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'RememberMeToken_userId_fkey'
    ) THEN
        ALTER TABLE "RememberMeToken"
            ADD CONSTRAINT "RememberMeToken_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
