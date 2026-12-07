// Why a notification was closed with "Close task" instead of its tasks being done.
export const DismissReason = {
  AlreadyDone: "AlreadyDone",
  Missed: "Missed",
  PlansChanged: "PlansChanged",
} as const;

export type DismissReason = (typeof DismissReason)[keyof typeof DismissReason];

export const DISMISS_REASONS = Object.values(DismissReason) as [DismissReason, ...DismissReason[]];

/** The choices in the Close task dialog. */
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
