import { z } from "zod";
import { FeedbackPriority, FeedbackStatus, FeedbackType } from "../constants/feedback.ts";

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((value) => (value ? value : undefined));

const feedbackFields = {
  type: z.enum(FeedbackType, { error: "Choose bug or enhancement" }),
  title: z.string().trim().min(1, "Title is required").max(120, "Title is too long"),
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(5000, "Description is too long"),
};

export const createFeedbackSchema = z.object({
  ...feedbackFields,
  pageUrl: optionalText(500, "Page is too long"),
  userAgent: optionalText(500, "Device info is too long"),
});
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;

// What the submitter can change while the item is still New.
export const updateFeedbackSchema = z.object({
  ...feedbackFields,
  pageUrl: optionalText(500, "Page is too long"),
});
export type UpdateFeedbackInput = z.infer<typeof updateFeedbackSchema>;

// Admin triage. Every field optional so the panel can save just what changed;
// null clears priority, "" clears internal notes.
export const adminFeedbackUpdateSchema = z.object({
  status: z.enum(FeedbackStatus).optional(),
  priority: z.enum(FeedbackPriority).nullable().optional(),
  internalNotes: z.string().trim().max(5000, "Notes are too long").optional(),
});
export type AdminFeedbackUpdateInput = z.infer<typeof adminFeedbackUpdateSchema>;

export const feedbackCommentSchema = z.object({
  body: z.string().trim().min(1, "Reply can't be empty").max(2000, "Reply is too long"),
});
export type FeedbackCommentInput = z.infer<typeof feedbackCommentSchema>;
