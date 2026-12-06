-- AlterTable
ALTER TABLE "medical_note" ADD COLUMN     "concern_notification_id" INTEGER,
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "medical_note" ADD CONSTRAINT "medical_note_concern_notification_id_fkey" FOREIGN KEY ("concern_notification_id") REFERENCES "notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;

