-- Data-only: notifications with nothing left to do no longer stay open.
-- New Arrival, and departure/back-available cards with no sign to take down,
-- are informational; a Pending Adoption card closes once its sign is posted
-- (or its sign task was cancelled by the step to Adopted).

UPDATE "notification" n
SET "resolved" = true, "resolved_at" = now()
WHERE n."resolved" = false
  AND (
    n."type" = 'NewArrival'
    OR (
      n."type" IN ('BackAvailable', 'ReturnedToRcc', 'PickedUp')
      AND NOT EXISTS (SELECT 1 FROM "sign_task" s WHERE s."notification_id" = n."id")
    )
    OR (
      n."type" = 'PendingAdoption'
      AND NOT EXISTS (
        SELECT 1 FROM "sign_task" s WHERE s."notification_id" = n."id" AND s."state" = 'Open'
      )
    )
  );
