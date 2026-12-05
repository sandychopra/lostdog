import { CatEntryType } from "./catEntryType.ts";
import { formatFecalScore } from "./fecalScore.ts";

// One-line summaries of a shift report cat entry, split into its Litter box
// and Food parts. Shared by the report email and the report detail page so
// both read the same.

/** "Obsidian", "Obsidian & Dovey", "Hocus, Pocus & Regan". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

interface SummaryEntry {
  entryType: string;
  cat?: { name: string } | null;
  group?: { cats: { name: string }[] } | null;
  fecalScores?: readonly number[] | null;
  fecalEmpty?: boolean | null;
  pee: boolean;
  peePoopNotes?: string | null;
  dryFoodAmount?: string | null;
  wetFoodAmount?: string | null;
  foodNotes?: string | null;
  groupDetails?: {
    cat: { name: string };
    wetFoodAmount?: string | null;
    foodNotes?: string | null;
  }[];
}

export interface SummaryLine {
  label: string;
  text: string;
}

export interface FoodSummary extends SummaryLine {
  /** One line per kennel mate that has its own wet food or notes. */
  sub: SummaryLine[];
}

export const SUMMARY_SEPARATOR = " · ";

export function catEntryLabel(entry: SummaryEntry): string {
  return entry.entryType === CatEntryType.Group
    ? joinNames((entry.group?.cats ?? []).map((c) => c.name))
    : (entry.cat?.name ?? "Unknown cat");
}

function parts(values: (string | null | undefined | false)[]): string {
  return values.filter((v): v is string => !!v).join(SUMMARY_SEPARATOR);
}

/** "Fecal 5, 7 · Pee: Yes · Notes: …" — every entry has one (pee is always set). */
export function litterBoxSummary(entry: SummaryEntry): SummaryLine {
  const fecal = formatFecalScore(entry);
  return {
    label: catEntryLabel(entry),
    text: parts([
      fecal && `Fecal ${fecal}`,
      `Pee: ${entry.pee ? "Yes" : "No"}`,
      entry.peePoopNotes && `Notes: ${entry.peePoopNotes}`,
    ]),
  };
}

/** "Dry All · Wet Some · Notes: …", or null when nothing about food was recorded. */
export function foodSummary(entry: SummaryEntry): FoodSummary | null {
  const isGroup = entry.entryType === CatEntryType.Group;
  const text = parts([
    entry.dryFoodAmount && `Dry ${entry.dryFoodAmount}`,
    !isGroup && entry.wetFoodAmount && `Wet ${entry.wetFoodAmount}`,
    entry.foodNotes && `Notes: ${entry.foodNotes}`,
  ]);
  const sub = isGroup
    ? (entry.groupDetails ?? [])
        .map((d) => ({
          label: d.cat.name,
          text: parts([
            d.wetFoodAmount && `Wet ${d.wetFoodAmount}`,
            d.foodNotes && `Notes: ${d.foodNotes}`,
          ]),
        }))
        .filter((line) => line.text !== "")
    : [];
  if (text === "" && sub.length === 0) return null;
  return { label: catEntryLabel(entry), text, sub };
}
