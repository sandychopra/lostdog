-- The status a cat was picked up from, so Undo pickup restores it.
ALTER TABLE "cat" ADD COLUMN "picked_up_from_status" "CatStatus";
