-- "Delete user" was always a soft delete; it's now called deactivate.
-- Renamed (not dropped and re-added) so existing deactivations are kept.
ALTER TABLE "user" RENAME COLUMN "deleted_at" TO "deactivated_at";

-- CreateEnum
CREATE TYPE "UserCategory" AS ENUM ('Student', 'Military', 'Regular', 'Substitute', 'Trainer');

-- AlterTable
ALTER TABLE "user" ADD COLUMN "categories" "UserCategory"[] DEFAULT ARRAY[]::"UserCategory"[];
