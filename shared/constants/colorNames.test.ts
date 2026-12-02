import { describe, expect, test } from "bun:test";
import { CAT_COLOR_PATTERNS } from "./catColorPattern.ts";
import { COLLAR_COLORS, matchCollarColor } from "./collarColor.ts";
import { normalizeColorName } from "./colorNames.ts";

describe("normalizeColorName", () => {
  test.each([
    ["light  BLUE", COLLAR_COLORS, "Light blue"],
    ["gray tabby&White", CAT_COLOR_PATTERNS, "Gray tabby & white"],
    ["orange / buff tabby", CAT_COLOR_PATTERNS, "Orange/buff tabby"],
    ["  siamese ", CAT_COLOR_PATTERNS, "Siamese"],
    // Off the list: spacing tidied, casing kept.
    ["cream  Point", CAT_COLOR_PATTERNS, "cream Point"],
  ] as const)("%p → %p", (value, list, expected) => {
    expect(normalizeColorName(value, list)).toBe(expected);
  });
});

describe("color picklists", () => {
  test.each([
    ["cat colors", CAT_COLOR_PATTERNS],
    ["collar colors", COLLAR_COLORS],
  ] as const)("%s are alphabetical and in sentence case", (_name, list) => {
    expect([...list]).toEqual([...list].sort((a, b) => a.localeCompare(b)));
    for (const entry of list) {
      // Every entry is already its own normalized spelling.
      expect(normalizeColorName(entry, [])).toBe(entry);
      // Only the first letter is capitalized, bar proper names.
      if (entry !== "Siamese") expect(entry.slice(1)).toBe(entry.slice(1).toLowerCase());
    }
  });

  test("Orange/buff tabby replaces Orange / Orange Tabby", () => {
    expect(CAT_COLOR_PATTERNS).toContain("Orange/buff tabby");
    expect(CAT_COLOR_PATTERNS).not.toContain("Orange / Orange Tabby");
  });

  test("matchCollarColor ignores case and spacing", () => {
    expect(matchCollarColor(" light Blue")).toBe("Light blue");
    expect(matchCollarColor("Teal")).toBeUndefined();
  });
});
