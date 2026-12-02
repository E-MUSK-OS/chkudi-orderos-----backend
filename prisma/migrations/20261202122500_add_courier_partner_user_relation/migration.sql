-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'CourierPartner_userId_fkey'
    ) THEN
        ALTER TABLE "CourierPartner"
        ADD CONSTRAINT "CourierPartner_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'CourierTrackingNumber_userId_fkey'
    ) THEN
        ALTER TABLE "CourierTrackingNumber"
        ADD CONSTRAINT "CourierTrackingNumber_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
