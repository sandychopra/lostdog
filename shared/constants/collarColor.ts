import { normalizeColorName } from "./colorNames.ts";

// Not an enum — collarColor stays free text in the schema/validation (like
// colorPattern), so a value typed outside this list still passes
// through (tidied by normalizeColorName). This is only the picklist shown in the Cat form, and the
// set of names the roster can draw as a colored dot.
// Sentence case, alphabetical.
export const COLLAR_COLORS = [
  "Black",
  "Blue",
  "Green",
  "Light blue",
  "Orange",
  "Pink",
  "Purple",
  "Red",
  "White",
  "Yellow",
] as const;

export type CollarColor = (typeof COLLAR_COLORS)[number];

/** The picklist entry matching a stored value, ignoring case/spacing ("light Blue" → "Light blue"). */
export function matchCollarColor(value: string | null | undefined): CollarColor | undefined {
  if (!value) return undefined;
  const normalized = normalizeColorName(value, COLLAR_COLORS);
  return COLLAR_COLORS.find((c) => c === normalized);
}
