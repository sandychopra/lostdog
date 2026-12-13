// Which automatic emails Admins can switch off (Email settings page). Each
// emailed notification type is its own key, except Manual, which splits into
// Announcement (message only) and Task (has checklist steps); submitted shift
// reports have their own key. A key with no saved setting is on.
export const EmailSettingKey = {
  NewArrival: "NewArrival",
  PendingAdoption: "PendingAdoption",
  Adopted: "Adopted",
  BackAvailable: "BackAvailable",
  ReturnedToPartner: "ReturnedToPartner",
  PickedUp: "PickedUp",
  Readmitted: "Readmitted",
  TransferredOut: "TransferredOut",
  TransferredIn: "TransferredIn",
  KennelMoveRequested: "KennelMoveRequested",
  KennelNeedsReset: "KennelNeedsReset",
  Announcement: "Announcement",
  Task: "Task",
  MedicalConcern: "MedicalConcern",
  ShiftReport: "ShiftReport",
} as const;

export type EmailSettingKey = (typeof EmailSettingKey)[keyof typeof EmailSettingKey];

export const EMAIL_SETTING_LABELS: Record<EmailSettingKey, string> = {
  NewArrival: "New Arrival",
  PendingAdoption: "Pending Adoption",
  Adopted: "Adopted",
  BackAvailable: "Back Available",
  ReturnedToPartner: "Returned to the partner rescue",
  PickedUp: "Picked Up",
  Readmitted: "Back at PetSmart",
  TransferredOut: "Moved to another location",
  TransferredIn: "Arrived from another location",
  KennelMoveRequested: "Kennel Move Requested",
  KennelNeedsReset: "Kennel Needs Reset",
  Announcement: "Announcement",
  Task: "Task",
  MedicalConcern: "Urgent medical or behavior concern",
  ShiftReport: "Submitted shift report",
};

/** The Email settings page's headings, in order. Every key appears once. */
export const EMAIL_SETTING_GROUPS: { title: string; keys: EmailSettingKey[] }[] = [
  {
    title: "Cat status",
    keys: [
      "NewArrival",
      "PendingAdoption",
      "Adopted",
      "BackAvailable",
      "ReturnedToPartner",
      "PickedUp",
      "Readmitted",
      "TransferredOut",
      "TransferredIn",
    ],
  },
  { title: "Kennels", keys: ["KennelMoveRequested", "KennelNeedsReset"] },
  { title: "Posts", keys: ["Announcement", "Task"] },
  { title: "Medical", keys: ["MedicalConcern"] },
  { title: "Shift reports", keys: ["ShiftReport"] },
];
