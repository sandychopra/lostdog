// Not an enum — colorPattern stays free text in the schema/validation so a
// value typed outside this list still passes through (tidied by
// normalizeColorName). This is only the suggested picklist shown in the UI.
// Sentence case, alphabetical; the cat-color migration
// (20261201000000_standardize_color_names) rewrote stored values to match.
export const CAT_COLOR_PATTERNS = [
  "Black",
  "Black & white",
  "Brown tabby",
  "Brown tabby & white",
  "Calico",
  "Dilute calico",
  "Dilute tortie",
  "Gray",
  "Gray & white",
  "Gray tabby",
  "Gray tabby & white",
  "Gray tuxedo",
  "Orange tabby & white",
  "Orange/buff tabby",
  "Seal point",
  "Siamese",
  "Silver tabby",
  "Tortie & white",
  "Tortoiseshell",
  "Tuxedo",
  "White",
] as const;
