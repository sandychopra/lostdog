-- CreateEnum
CREATE TYPE "DismissReason" AS ENUM ('AlreadyDone', 'Missed', 'PlansChanged');

-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "dismiss_reason" "DismissReason";
