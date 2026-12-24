-- Safe additive migration: add nullable refresh token columns without modifying or dropping existing data
ALTER TABLE "Marketing_Saas_Connections"
ADD COLUMN IF NOT EXISTS "saasRefreshToken" TEXT;

ALTER TABLE "WhatsApp_Connections"
ADD COLUMN IF NOT EXISTS "waRefreshToken" TEXT;
