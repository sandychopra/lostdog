-- Rename "Group" (what the UI calls "Kennel mates") to KennelMates everywhere,
-- in place: tables, columns, enum value, indexes and constraints keep their
-- data and only change names.

ALTER TYPE "CatEntryType" RENAME VALUE 'Group' TO 'KennelMates';

ALTER TABLE "group" RENAME TO "kennel_mates";
ALTER TABLE "kennel_mates" RENAME CONSTRAINT "group_pkey" TO "kennel_mates_pkey";
ALTER TABLE "kennel_mates" RENAME CONSTRAINT "group_kennel_id_fkey" TO "kennel_mates_kennel_id_fkey";
ALTER INDEX "group_kennel_id_idx" RENAME TO "kennel_mates_kennel_id_idx";
ALTER SEQUENCE "group_id_seq" RENAME TO "kennel_mates_id_seq";

ALTER TABLE "group_entry_cat_detail" RENAME TO "kennel_mates_entry_cat_detail";
ALTER TABLE "kennel_mates_entry_cat_detail" RENAME CONSTRAINT "group_entry_cat_detail_pkey" TO "kennel_mates_entry_cat_detail_pkey";
ALTER TABLE "kennel_mates_entry_cat_detail" RENAME CONSTRAINT "group_entry_cat_detail_cat_entry_id_fkey" TO "kennel_mates_entry_cat_detail_cat_entry_id_fkey";
ALTER TABLE "kennel_mates_entry_cat_detail" RENAME CONSTRAINT "group_entry_cat_detail_cat_id_fkey" TO "kennel_mates_entry_cat_detail_cat_id_fkey";
ALTER INDEX "group_entry_cat_detail_cat_entry_id_cat_id_key" RENAME TO "kennel_mates_entry_cat_detail_cat_entry_id_cat_id_key";
ALTER SEQUENCE "group_entry_cat_detail_id_seq" RENAME TO "kennel_mates_entry_cat_detail_id_seq";

ALTER TABLE "cat" RENAME COLUMN "group_id" TO "kennel_mates_id";
ALTER TABLE "cat" RENAME CONSTRAINT "cat_group_id_fkey" TO "cat_kennel_mates_id_fkey";
ALTER INDEX "cat_group_id_idx" RENAME TO "cat_kennel_mates_id_idx";

ALTER TABLE "cat_entry" RENAME COLUMN "group_id" TO "kennel_mates_id";
ALTER TABLE "cat_entry" RENAME CONSTRAINT "cat_entry_group_id_fkey" TO "cat_entry_kennel_mates_id_fkey";
ALTER INDEX "cat_entry_group_id_idx" RENAME TO "cat_entry_kennel_mates_id_idx";

ALTER TABLE "checklist_action" RENAME COLUMN "group_id" TO "kennel_mates_id";
ALTER TABLE "checklist_action" RENAME CONSTRAINT "checklist_action_group_id_fkey" TO "checklist_action_kennel_mates_id_fkey";

ALTER TABLE "kennel_move_request" RENAME COLUMN "group_id" TO "kennel_mates_id";
ALTER TABLE "kennel_move_request" RENAME CONSTRAINT "kennel_move_request_group_id_fkey" TO "kennel_move_request_kennel_mates_id_fkey";
ALTER INDEX "kennel_move_request_group_id_idx" RENAME TO "kennel_move_request_kennel_mates_id_idx";
