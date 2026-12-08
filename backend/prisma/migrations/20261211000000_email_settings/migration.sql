-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "email_skipped" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "shift_report" ADD COLUMN     "email_skipped" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "email_setting" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "email_setting_pkey" PRIMARY KEY ("key")
);

-- AddForeignKey
ALTER TABLE "email_setting" ADD CONSTRAINT "email_setting_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
