// Not knowing is just leaving it blank (the form's "Optional"), so there's no
// "Unknown" value.
export const CatSex = {
  Male: "Male",
  Female: "Female",
} as const;

export type CatSex = (typeof CatSex)[keyof typeof CatSex];
