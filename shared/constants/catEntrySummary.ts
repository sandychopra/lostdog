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
  kennelMates?: { cats: { name: string }[]; bonded?: boolean } | null;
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

// Structured versions for the report page's and the email's tables: one row
// per cat entry, one field per column. A field is null when not recorded.

export interface LitterBoxRow {
  label: string;
  bonded: boolean;
  /** "5, 7", or "None" when there was no bowel movement. */
  fecal: string | null;
  pee: "Yes" | "No" | null;
  notes: string | null;
}

export function litterBoxRow(entry: SummaryEntry): LitterBoxRow {
  return {
    label: catEntryLabel(entry),
    bonded: entry.kennelMates?.bonded === true,
    fecal: formatFecalScore(entry) || null,
    pee: entry.pee === true ? "Yes" : entry.pee === false ? "No" : null,
    notes: entry.peePoopNotes || null,
  };
}

export interface FoodRowCat {
  name: string;
  wet: string | null;
  notes: string | null;
}

export interface FoodRow {
  label: string;
  bonded: boolean;
  dry: string | null;
  /** An individual cat's wet food; kennel mates have theirs in perCat. */
  wet: string | null;
  notes: string | null;
  /** Kennel mates only: each cat that has its own wet food or notes. */
  perCat: FoodRowCat[];
}

/** Null when nothing about food was recorded (e.g. a blank draft entry). */
export function foodRow(entry: SummaryEntry): FoodRow | null {
  const isKennelMates = entry.entryType === CatEntryType.KennelMates;
  const perCat = isKennelMates
    ? (entry.kennelMatesDetails ?? [])
        .map((d) => ({
          name: d.cat.name,
          wet: d.wetFoodAmount || null,
          notes: d.foodNotes || null,
        }))
        .filter((c) => c.wet !== null || c.notes !== null)
    : [];
  const row: FoodRow = {
    label: catEntryLabel(entry),
    bonded: entry.kennelMates?.bonded === true,
    dry: entry.dryFoodAmount || null,
    wet: isKennelMates ? null : entry.wetFoodAmount || null,
    notes: entry.foodNotes || null,
    perCat,
  };
  if (row.dry === null && row.wet === null && row.notes === null && perCat.length === 0)
    return null;
  return row;
}
