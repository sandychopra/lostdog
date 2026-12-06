/** What kind of volunteer someone is. A user can have any number of these. */
export const UserCategory = {
  Student: "Student",
  Military: "Military",
  Regular: "Regular",
  Substitute: "Substitute",
  Trainer: "Trainer",
} as const;

export type UserCategory = (typeof UserCategory)[keyof typeof UserCategory];

/** Display order for checkboxes, badges and filter chips. */
export const USER_CATEGORIES: UserCategory[] = Object.values(UserCategory);
