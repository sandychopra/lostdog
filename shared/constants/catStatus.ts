export const CatStatus = {
  Available: "Available",
  PendingAdoption: "PendingAdoption",
  Adopted: "Adopted",
  PickedUp: "PickedUp",
} as const;

export type CatStatus = (typeof CatStatus)[keyof typeof CatStatus];

/** What people see for each status (the values above are code names). */
export const CAT_STATUS_LABELS: Record<CatStatus, string> = {
  [CatStatus.Available]: "Available",
  [CatStatus.PendingAdoption]: "Pending Adoption",
  [CatStatus.Adopted]: "Adopted",
  [CatStatus.PickedUp]: "Picked Up",
};
