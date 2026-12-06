export const NotificationType = {
  NewArrival: "NewArrival",
  PendingAdoption: "PendingAdoption",
  Adopted: "Adopted",
  BackAvailable: "BackAvailable",
  ReturnedToRcc: "ReturnedToRcc",
  KennelMoveRequested: "KennelMoveRequested",
  KennelNeedsReset: "KennelNeedsReset",
  DewormerDue: "DewormerDue",
  ProbioticNeeded: "ProbioticNeeded",
  PickedUp: "PickedUp",
  Manual: "Manual",
  MedicalConcern: "MedicalConcern",
  Readmitted: "Readmitted",
} as const;

export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];
