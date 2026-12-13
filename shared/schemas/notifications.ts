import { z } from "zod";
import { ChecklistActionType } from "../constants/checklistActionType.ts";
import { DISMISS_REASONS } from "../constants/dismissReason.ts";

const freeTextTaskSchema = z.object({
  actionType: z.literal(ChecklistActionType.FreeText),
  description: z.string().trim().min(1, "Description is required"),
});

const resetKennelTaskSchema = z.object({
  actionType: z.literal(ChecklistActionType.ResetKennel),
  kennelId: z.coerce.number("Kennel is required").int().positive("Kennel is required"),
});

const moveCatTaskSchema = z
  .object({
    actionType: z.literal(ChecklistActionType.MoveCat),
    kennelId: z.coerce.number("Kennel is required").int().positive("Kennel is required"),
    catId: z.coerce.number().int().positive().optional(),
    kennelMatesId: z.coerce.number().int().positive().optional(),
  })
  .refine((task) => (task.catId !== undefined) !== (task.kennelMatesId !== undefined), {
    error: "Move steps need exactly one of a cat or kennel mates",
  });

const taskSchema = z.discriminatedUnion("actionType", [
  freeTextTaskSchema,
  resetKennelTaskSchema,
  moveCatTaskSchema,
]);
export type TaskInput = z.infer<typeof taskSchema>;

// message is required only when there are no tasks — a task list can stand on
// its own (title + steps), the same way a plain notification stands on title +
// message with no tasks.
export const createManualNotificationSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200, "Title is too long"),
    message: z.string().trim().optional(),
    tasks: z.array(taskSchema).default([]),
  })
  .refine((data) => data.tasks.length > 0 || !!data.message, {
    error: "Message is required when there are no tasks",
    path: ["message"],
  });
export type CreateManualNotificationInput = z.infer<typeof createManualNotificationSchema>;

// Tasks are set once at creation and aren't editable afterward (only
// completable) — editing an notification only ever touches title/message.
// message stays optional here too: an notification created with tasks and no
// message must still be editable by title alone. The route enforces that a
// task-less notification can't be edited down to an empty message.
export const updateManualNotificationSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200, "Title is too long"),
  message: z.string().trim().optional(),
});
export type UpdateManualNotificationInput = z.infer<typeof updateManualNotificationSchema>;

// Anyone signed in can raise a medical concern about a cat in care: what's
// wrong, in their own words. It stays open until an Admin marks it handled.
export const createMedicalConcernSchema = z.object({
  catId: z.coerce.number("Pick a cat").int().positive("Pick a cat"),
  message: z.string().trim().min(1, "Describe what's wrong").max(2000, "Description is too long"),
});
export type CreateMedicalConcernInput = z.infer<typeof createMedicalConcernSchema>;

// Marking a notification handled/resolved (Admin). A medical concern can carry
// a short note on what was done, saved as the card's comment.
export const resolveNotificationSchema = z.object({
  note: z
    .string()
    .trim()
    .max(2000, "Note is too long")
    .optional()
    .transform((note) => (note ? note : undefined)),
});
export type ResolveNotificationInput = z.infer<typeof resolveNotificationSchema>;

// Any Volunteer or Admin can leave one free-text note on any notification type —
// not gated like the Manual-only create/edit/delete/resolve actions above. An
// empty string clears the comment.
export const notificationCommentSchema = z.object({
  comment: z.string().trim().max(2000, "Comment is too long"),
});
export type NotificationCommentInput = z.infer<typeof notificationCommentSchema>;

// An Admin can "Cancel task" on a notification (closed without being done),
// with an optional short note. The reason is no longer asked for; older app
// versions may still send one, and cards closed with one keep showing it.
export const dismissNotificationSchema = z.object({
  reason: z.enum(DISMISS_REASONS).optional(),
  note: z
    .string()
    .trim()
    .max(500, "Note is too long")
    .optional()
    .transform((note) => (note ? note : undefined)),
});
export type DismissNotificationInput = z.infer<typeof dismissNotificationSchema>;
