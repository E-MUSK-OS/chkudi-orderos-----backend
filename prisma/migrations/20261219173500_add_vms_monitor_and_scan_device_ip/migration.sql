-- Safe additive migration: add videoMonitorIp and scanDeviceIp to VMSScan without any data loss
ALTER TABLE "VMSScan" ADD COLUMN IF NOT EXISTS "videoMonitorIp" TEXT;
ALTER TABLE "VMSScan" ADD COLUMN IF NOT EXISTS "scanDeviceIp" TEXT;
