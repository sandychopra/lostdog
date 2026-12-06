-- CreateTable
CREATE TABLE "reminder" (
    "id" SERIAL NOT NULL,
    "text" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reminder_pkey" PRIMARY KEY ("id")
);

-- Starting reminders, from the volunteer coordinator's emails.
INSERT INTO "reminder" ("text", "sort_order", "updated_at") VALUES
  ('Take toys down from the kennel tops. Kitties can roll on them and fall, or knock them off.', 1, CURRENT_TIMESTAMP),
  ('Clean the sink and the pooper scoopers at the end of every shift.', 2, CURRENT_TIMESTAMP),
  ('Never let litter go down the sink drain. It clogs the pipes.', 3, CURRENT_TIMESTAMP),
  ('Wipe up any messes straight into the trash can, not the sink.', 4, CURRENT_TIMESTAMP),
  ('Don''t leave toys in the kennels. They can be a hazard to cats and kittens.', 5, CURRENT_TIMESTAMP);
