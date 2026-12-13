export const NotificationType = {
  NewArrival: "NewArrival",
  PendingAdoption: "PendingAdoption",
  Adopted: "Adopted",
  BackAvailable: "BackAvailable",
  ReturnedToPartner: "ReturnedToPartner",
  KennelMoveRequested: "KennelMoveRequested",
  KennelNeedsReset: "KennelNeedsReset",
  DewormerDue: "DewormerDue",
  ProbioticNeeded: "ProbioticNeeded",
  PickedUp: "PickedUp",
  Manual: "Manual",
  MedicalConcern: "MedicalConcern",
  Readmitted: "Readmitted",
  TransferredOut: "TransferredOut",
  TransferredIn: "TransferredIn",
} as const;

export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];
