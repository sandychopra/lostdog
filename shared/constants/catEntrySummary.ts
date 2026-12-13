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
  kennelMates?: { cats: { name: string }[] } | null;
  fecalScores?: readonly number[] | null;
  fecalEmpty?: boolean | null;
  pee?: boolean | null;
  peePoopNotes?: string | null;
  dryFoodAmount?: string | null;
  wetFoodAmount?: string | null;
  foodNotes?: string | null;
  kennelMatesDetails?: {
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
  return entry.entryType === CatEntryType.KennelMates
    ? joinNames((entry.kennelMates?.cats ?? []).map((c) => c.name))
    : (entry.cat?.name ?? "Unknown cat");
}

function parts(values: (string | null | undefined | false)[]): string {
  return values.filter((v): v is string => !!v).join(SUMMARY_SEPARATOR);
}

/** "Fecal 5, 7 · Pee: Yes · Notes: …"; parts not recorded are left out. */
export function litterBoxSummary(entry: SummaryEntry): SummaryLine {
  const fecal = formatFecalScore(entry);
  const text = parts([
    fecal && `Fecal ${fecal}`,
    entry.pee === true && "Pee: Yes",
    entry.pee === false && "Pee: No",
    entry.peePoopNotes && `Notes: ${entry.peePoopNotes}`,
  ]);
  // Submitting requires fecal and pee, so only a draft can get here blank.
  return { label: catEntryLabel(entry), text: text || "Not recorded" };
}

/** "Dry All · Wet Some · Notes: …", or null when nothing about food was recorded. */
export function foodSummary(entry: SummaryEntry): FoodSummary | null {
  const isKennelMates = entry.entryType === CatEntryType.KennelMates;
  const text = parts([
    entry.dryFoodAmount && `Dry ${entry.dryFoodAmount}`,
    !isKennelMates && entry.wetFoodAmount && `Wet ${entry.wetFoodAmount}`,
    entry.foodNotes && `Notes: ${entry.foodNotes}`,
  ]);
  const sub = isKennelMates
    ? (entry.kennelMatesDetails ?? [])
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
