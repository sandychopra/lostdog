export const CatEntryType = {
  Individual: "Individual",
  KennelMates: "KennelMates",
} as const;

export type CatEntryType = (typeof CatEntryType)[keyof typeof CatEntryType];
