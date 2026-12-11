-- AlterTable
ALTER TABLE "Webstore" ADD COLUMN "parentWebstoreId" TEXT;

-- AddForeignKey
ALTER TABLE "Webstore" ADD CONSTRAINT "Webstore_parentWebstoreId_fkey" FOREIGN KEY ("parentWebstoreId") REFERENCES "Webstore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Webstore_parentWebstoreId_idx" ON "Webstore"("parentWebstoreId");
