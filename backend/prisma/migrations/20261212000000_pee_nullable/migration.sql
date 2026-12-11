-- Pee is now Pee (true) / No pee (false) / not recorded (null).
ALTER TABLE "cat_entry" ALTER COLUMN "pee" DROP DEFAULT,
ALTER COLUMN "pee" DROP NOT NULL;

-- Under the old single checkbox an unticked box meant "nobody ticked it", so
-- open drafts go back to "not recorded" rather than silently claiming No pee.
-- Submitted reports keep false, which now reads as No pee.
UPDATE "cat_entry" SET "pee" = NULL
WHERE "pee" = false
  AND "shift_report_id" IN (SELECT "id" FROM "shift_report" WHERE "status" = 'Draft');
