-- Merge the two toy reminders into one. Matched on their original text, so
-- this is a no-op wherever an Admin has already edited or removed them.
UPDATE "reminder"
SET "text" = 'Don''t leave toys in the kennels or on the kennel tops. They''re a hazard to cats and kittens, who can roll on them and fall.',
    "updated_at" = CURRENT_TIMESTAMP
WHERE "text" = 'Take toys down from the kennel tops. Kitties can roll on them and fall, or knock them off.';

DELETE FROM "reminder"
WHERE "text" = 'Don''t leave toys in the kennels. They can be a hazard to cats and kittens.';
