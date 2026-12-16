-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "caused_by_cat_id" INTEGER;

-- CreateIndex
CREATE INDEX "notification_caused_by_cat_id_idx" ON "notification"("caused_by_cat_id");

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_caused_by_cat_id_fkey" FOREIGN KEY ("caused_by_cat_id") REFERENCES "cat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
