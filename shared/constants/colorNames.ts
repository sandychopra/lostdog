// Shared spelling rules for the color picklists (cat color/pattern, collar
// color): sentence case, " & " with a space each side, "/" with none.

/** Whitespace and separators tidied, casing untouched. */
function tidy(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*&\s*/g, " & ")
    .replace(/\s*\/\s*/g, "/");
}

/**
 * The list's canonical entry when `value` matches one ignoring case and
 * spacing ("light  BLUE" → "Light blue"); otherwise `value` with only its
 * spacing tidied, so a name typed outside the list keeps its casing.
 */
export function normalizeColorName(value: string, list: readonly string[]): string {
  const tidied = tidy(value);
  const lower = tidied.toLowerCase();
  return list.find((entry) => entry.toLowerCase() === lower) ?? tidied;
}
