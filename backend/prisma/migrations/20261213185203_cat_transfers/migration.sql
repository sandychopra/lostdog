-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'TransferredOut';
ALTER TYPE "NotificationType" ADD VALUE 'TransferredIn';

-- CreateTable
CREATE TABLE "cat_transfer" (
    "id" SERIAL NOT NULL,
    "cat_id" INTEGER NOT NULL,
    "from_location_id" INTEGER NOT NULL,
    "to_location_id" INTEGER NOT NULL,
    "transferred_by_id" TEXT NOT NULL,
    "note" TEXT,
    "transferred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cat_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cat_transfer_cat_id_idx" ON "cat_transfer"("cat_id");

-- AddForeignKey
ALTER TABLE "cat_transfer" ADD CONSTRAINT "cat_transfer_cat_id_fkey" FOREIGN KEY ("cat_id") REFERENCES "cat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transfer" ADD CONSTRAINT "cat_transfer_from_location_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transfer" ADD CONSTRAINT "cat_transfer_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transfer" ADD CONSTRAINT "cat_transfer_transferred_by_id_fkey" FOREIGN KEY ("transferred_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
