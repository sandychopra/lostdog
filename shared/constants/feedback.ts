// Mirror the FeedbackType / FeedbackStatus / FeedbackPriority Prisma enums.

export const FeedbackType = {
  Bug: "Bug",
  Enhancement: "Enhancement",
} as const;
export type FeedbackType = (typeof FeedbackType)[keyof typeof FeedbackType];

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  Bug: "Bug",
  Enhancement: "Enhancement",
};

export const FeedbackStatus = {
  New: "New",
  UnderReview: "UnderReview",
  Planned: "Planned",
  Done: "Done",
  WontDo: "WontDo",
} as const;
export type FeedbackStatus = (typeof FeedbackStatus)[keyof typeof FeedbackStatus];

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  New: "New",
  UnderReview: "Under review",
  Planned: "Planned",
  Done: "Done",
  WontDo: "Won't do",
};

/** Statuses still awaiting work — the list's "Open" filter. */
export const OPEN_FEEDBACK_STATUSES: FeedbackStatus[] = [
  FeedbackStatus.New,
  FeedbackStatus.UnderReview,
  FeedbackStatus.Planned,
];

export const FeedbackPriority = {
  Low: "Low",
  Medium: "Medium",
  High: "High",
} as const;
export type FeedbackPriority = (typeof FeedbackPriority)[keyof typeof FeedbackPriority];

/** Screenshots allowed per feedback item. */
export const MAX_FEEDBACK_ATTACHMENTS = 3;
