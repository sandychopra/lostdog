// Why a notification was closed with "Cancel task" instead of its steps being
// done. No longer asked for: kept so cards closed with a reason still show it.
export const DismissReason = {
  AlreadyDone: "AlreadyDone",
  Missed: "Missed",
  PlansChanged: "PlansChanged",
} as const;

export type DismissReason = (typeof DismissReason)[keyof typeof DismissReason];

export const DISMISS_REASONS = Object.values(DismissReason) as [DismissReason, ...DismissReason[]];

/** The closed card's status badge. */
export const DISMISS_REASON_BADGES: Record<DismissReason, string> = {
  AlreadyDone: "Already done",
  Missed: "Missed",
  PlansChanged: "Plans changed",
};
