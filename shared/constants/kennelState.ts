export const KennelState = {
  Ready: "Ready",
  Occupied: "Occupied",
  NeedsReset: "NeedsReset",
  Planned: "Planned",
} as const;

export type KennelState = (typeof KennelState)[keyof typeof KennelState];

// What users see. The stored value stays "Ready"; volunteers know an
// unoccupied, cleaned kennel as "Empty".
export const KENNEL_STATE_LABELS: Record<KennelState, string> = {
  [KennelState.Ready]: "Empty",
  [KennelState.Occupied]: "Occupied",
  [KennelState.NeedsReset]: "Needs reset",
  [KennelState.Planned]: "Planned",
};

// The subset of KennelState a volunteer can report during a shift — Planned
// stays admin-only (set from the Kennel edit form for a future arrival).
export const ReportableKennelState = {
  Ready: KennelState.Ready,
  Occupied: KennelState.Occupied,
  NeedsReset: KennelState.NeedsReset,
} as const;

export type ReportableKennelState =
  (typeof ReportableKennelState)[keyof typeof ReportableKennelState];

// A kennel's actual current state maps 1:1 onto a reportable one, except
// Planned — which has no equivalent, since it's not something a volunteer can
// ever have observed. Ready is the closest fallback default (unoccupied).
export function toReportableKennelState(state: KennelState): ReportableKennelState {
  return state === KennelState.Planned ? KennelState.Ready : state;
}

// Shift report summaries (email and report page) list only the kennels that
// need someone's attention: Empty (Ready) or Needs reset. Occupied is the
// normal state and would only add noise.
export function isKennelStateWorthReporting(state: KennelState): boolean {
  return state === KennelState.Ready || state === KennelState.NeedsReset;
}

// Shown in place of the list when every reported kennel was Occupied.
export const ALL_KENNELS_OCCUPIED = "All kennels occupied.";
