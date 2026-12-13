-- Each organization names its own partner rescue (Lost Dog's is the RCC),
-- so "Returned to RCC" becomes "Returned to partner", and organizations get
-- a logo.
ALTER TYPE "NotificationType" RENAME VALUE 'ReturnedToRcc' TO 'ReturnedToPartner';
UPDATE "email_setting" SET "key" = 'ReturnedToPartner' WHERE "key" = 'ReturnedToRcc';

ALTER TABLE "organization" ADD COLUMN "partner_rescue_name" TEXT,
ADD COLUMN "logo_key" TEXT;

UPDATE "organization" SET "partner_rescue_name" = 'RCC' WHERE "slug" = 'lost-dog';
