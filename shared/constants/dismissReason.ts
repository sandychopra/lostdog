// Why a notification was closed with "Cancel task" instead of its steps being done.
// AlreadyDone is no longer offered (if it was done, tick its box), but cards
// closed with it before still show it.
export const DismissReason = {
  AlreadyDone: "AlreadyDone",
  Missed: "Missed",
  PlansChanged: "PlansChanged",
} as const;

export type DismissReason = (typeof DismissReason)[keyof typeof DismissReason];

export const DISMISS_REASONS = Object.values(DismissReason) as [DismissReason, ...DismissReason[]];

/** The reasons the Cancel task dialog offers. */
export const DISMISS_REASON_CHOICES: DismissReason[] = [
  DismissReason.Missed,
  DismissReason.PlansChanged,
];

/** Each reason's wording in the Cancel task dialog. */
export const DISMISS_REASON_OPTIONS: Record<DismissReason, string> = {
  AlreadyDone: "Already done, just not ticked",
  Missed: "Missed — too late now",
  PlansChanged: "Plans changed",
};

/** The closed card's status badge. */
export const DISMISS_REASON_BADGES: Record<DismissReason, string> = {
  AlreadyDone: "Already done",
  Missed: "Missed",
  PlansChanged: "Plans changed",
};
