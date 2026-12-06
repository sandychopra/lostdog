import { z } from "zod";

export const REMINDER_MAX_LENGTH = 280;

const reminderText = z
  .string()
  .trim()
  .min(1, "Reminder text is required")
  .max(REMINDER_MAX_LENGTH, `Keep it under ${REMINDER_MAX_LENGTH} characters`);

export const createReminderSchema = z.object({ text: reminderText });

export type CreateReminderInput = z.infer<typeof createReminderSchema>;

export const updateReminderSchema = z
  .object({ text: reminderText, active: z.boolean() })
  .partial()
  .refine((data) => data.text !== undefined || data.active !== undefined, "Nothing to update");

export type UpdateReminderInput = z.infer<typeof updateReminderSchema>;

export const moveReminderSchema = z.object({ direction: z.enum(["up", "down"]) });

export type MoveReminderInput = z.infer<typeof moveReminderSchema>;
