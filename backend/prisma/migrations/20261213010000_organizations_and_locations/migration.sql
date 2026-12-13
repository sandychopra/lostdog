-- Multi-location support: Organization -> Location, with per-location
-- memberships replacing the global User.role, and every roster/report/
-- notification row scoped to one location.
--
-- An existing database (anything already in it) is moved into one
-- organization and location: "Lost Dog and Cat Rescue Foundation" /
-- "7 Corners". A fresh database gets none; a super admin creates them.

CREATE TYPE "LocationRole" AS ENUM ('Volunteer', 'Admin');
CREATE TYPE "OrganizationRole" AS ENUM ('Admin');

-- CreateTable
CREATE TABLE "organization" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location" (
    "id" SERIAL NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL DEFAULT 'America/New_York',
    "notification_emails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_membership" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "role" "OrganizationRole" NOT NULL DEFAULT 'Admin',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_membership" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "location_id" INTEGER NOT NULL,
    "role" "LocationRole" NOT NULL DEFAULT 'Volunteer',
    "categories" "UserCategory"[] DEFAULT ARRAY[]::"UserCategory"[],
    "deactivated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "location_membership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organization_slug_key" ON "organization"("slug");

-- CreateIndex
CREATE INDEX "location_organization_id_idx" ON "location"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "location_organization_id_slug_key" ON "location"("organization_id", "slug");

-- CreateIndex
CREATE INDEX "organization_membership_organization_id_idx" ON "organization_membership"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_membership_user_id_organization_id_key" ON "organization_membership"("user_id", "organization_id");

-- CreateIndex
CREATE INDEX "location_membership_location_id_idx" ON "location_membership"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "location_membership_user_id_location_id_key" ON "location_membership"("user_id", "location_id");

-- The existing data's organization and location, only when there is data.
INSERT INTO "organization" ("name", "slug", "updated_at")
SELECT 'Lost Dog and Cat Rescue Foundation', 'lost-dog', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "user") OR EXISTS (SELECT 1 FROM "kennel") OR EXISTS (SELECT 1 FROM "cat");

INSERT INTO "location" ("organization_id", "name", "slug", "updated_at")
SELECT "id", '7 Corners', '7-corners', CURRENT_TIMESTAMP FROM "organization" WHERE "slug" = 'lost-dog';

-- Memberships from the old global role: everyone joins the location with
-- their role and categories, and Admins also become organization admins.
INSERT INTO "location_membership" ("user_id", "location_id", "role", "categories", "updated_at")
SELECT u."id", l."id", u."role"::text::"LocationRole", u."categories", CURRENT_TIMESTAMP
FROM "user" u CROSS JOIN "location" l;

INSERT INTO "organization_membership" ("user_id", "organization_id", "role")
SELECT u."id", o."id", 'Admin' FROM "user" u CROSS JOIN "organization" o WHERE u."role" = 'Admin';

ALTER TABLE "activity_log" ADD COLUMN "location_id" INTEGER;
UPDATE "activity_log" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "cat" ADD COLUMN "location_id" INTEGER;
UPDATE "cat" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "kennel" ADD COLUMN "location_id" INTEGER;
UPDATE "kennel" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "kennel_mates" ADD COLUMN "location_id" INTEGER;
UPDATE "kennel_mates" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "kennel_move_request" ADD COLUMN "location_id" INTEGER;
UPDATE "kennel_move_request" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "kennel_prep_checklist" ADD COLUMN "location_id" INTEGER;
UPDATE "kennel_prep_checklist" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "litter" ADD COLUMN "location_id" INTEGER;
UPDATE "litter" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "notification" ADD COLUMN "location_id" INTEGER;
UPDATE "notification" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "photo" ADD COLUMN "location_id" INTEGER;
UPDATE "photo" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "reminder" ADD COLUMN "location_id" INTEGER;
UPDATE "reminder" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "shift_report" ADD COLUMN "location_id" INTEGER;
UPDATE "shift_report" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "sign_task" ADD COLUMN "location_id" INTEGER;
UPDATE "sign_task" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "email_setting" ADD COLUMN "location_id" INTEGER;
UPDATE "email_setting" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);
ALTER TABLE "feedback" ADD COLUMN "location_id" INTEGER;
UPDATE "feedback" SET "location_id" = (SELECT "id" FROM "location" LIMIT 1);

-- A fresh database has no location, but its migrations already inserted the
-- starting reminders; new locations get their own copy (see lib/locations.ts).
DELETE FROM "reminder" WHERE "location_id" IS NULL;
DELETE FROM "email_setting" WHERE "location_id" IS NULL;

ALTER TABLE "activity_log" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "cat" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "kennel" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "kennel_mates" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "kennel_move_request" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "kennel_prep_checklist" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "litter" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "notification" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "photo" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "reminder" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "shift_report" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "sign_task" ALTER COLUMN "location_id" SET NOT NULL;
ALTER TABLE "email_setting" ALTER COLUMN "location_id" SET NOT NULL;

-- Kennel numbers and email settings are per location now.
DROP INDEX "kennel_number_key";
ALTER TABLE "email_setting" DROP CONSTRAINT "email_setting_pkey",
ADD CONSTRAINT "email_setting_pkey" PRIMARY KEY ("location_id", "key");

-- The global role and categories moved to location_membership.
ALTER TABLE "user" DROP COLUMN "categories",
DROP COLUMN "role",
ADD COLUMN "is_super_admin" BOOLEAN NOT NULL DEFAULT false;
DROP TYPE "Role";

-- CreateIndex
CREATE INDEX "activity_log_location_id_idx" ON "activity_log"("location_id");

-- CreateIndex
CREATE INDEX "cat_location_id_idx" ON "cat"("location_id");

-- CreateIndex
CREATE INDEX "feedback_location_id_idx" ON "feedback"("location_id");

-- CreateIndex
CREATE UNIQUE INDEX "kennel_location_id_number_key" ON "kennel"("location_id", "number");

-- CreateIndex
CREATE INDEX "kennel_mates_location_id_idx" ON "kennel_mates"("location_id");

-- CreateIndex
CREATE INDEX "kennel_move_request_location_id_idx" ON "kennel_move_request"("location_id");

-- CreateIndex
CREATE INDEX "kennel_prep_checklist_location_id_idx" ON "kennel_prep_checklist"("location_id");

-- CreateIndex
CREATE INDEX "litter_location_id_idx" ON "litter"("location_id");

-- CreateIndex
CREATE INDEX "notification_location_id_idx" ON "notification"("location_id");

-- CreateIndex
CREATE INDEX "photo_location_id_idx" ON "photo"("location_id");

-- CreateIndex
CREATE INDEX "reminder_location_id_idx" ON "reminder"("location_id");

-- CreateIndex
CREATE INDEX "shift_report_location_id_idx" ON "shift_report"("location_id");

-- CreateIndex
CREATE INDEX "sign_task_location_id_idx" ON "sign_task"("location_id");

-- AddForeignKey
ALTER TABLE "location" ADD CONSTRAINT "location_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_membership" ADD CONSTRAINT "organization_membership_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_membership" ADD CONSTRAINT "location_membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_membership" ADD CONSTRAINT "location_membership_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat" ADD CONSTRAINT "cat_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kennel_mates" ADD CONSTRAINT "kennel_mates_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "litter" ADD CONSTRAINT "litter_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_setting" ADD CONSTRAINT "email_setting_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kennel" ADD CONSTRAINT "kennel_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_report" ADD CONSTRAINT "shift_report_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo" ADD CONSTRAINT "photo_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kennel_prep_checklist" ADD CONSTRAINT "kennel_prep_checklist_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sign_task" ADD CONSTRAINT "sign_task_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kennel_move_request" ADD CONSTRAINT "kennel_move_request_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

