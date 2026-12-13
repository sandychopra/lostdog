import { z } from "zod";
import { ShiftType } from "../constants/shiftType.ts";
import { CatEntryType } from "../constants/catEntryType.ts";
import { FoodAmount } from "../constants/foodAmount.ts";
import { SplitShiftPosition } from "../constants/splitShiftPosition.ts";
import { ReportableKennelState } from "../constants/kennelState.ts";
import { emptyToUndefined } from "./helpers.ts";

const distinctCatIds = (message: string) =>
  z
    .array(z.coerce.number().int().positive())
    .refine((ids) => new Set(ids).size === ids.length, message);

// Several scores can be picked. "None" (fecalEmpty — no bowel movement to
// score) is its own answer and can't be combined with scores — see the refine
// in buildCatEntrySchema.
const fecalScoresField = z
  .array(
    z.coerce
      .number("Fecal score must be a number")
      .int("Fecal score must be a whole number")
      .min(1, "Fecal score must be 1–7")
      .max(7, "Fecal score must be 1–7"),
  )
  .refine((scores) => new Set(scores).size === scores.length, "Fecal scores must be distinct")
  .default([]);
const fecalEmptyField = z.boolean().default(false);
// Pee (true) / No pee (false) / not recorded yet (null). Submitting needs one
// of the two answers (requireCatEntryAnswers); a draft can leave it blank.
const peeField = z.boolean().nullable().default(null);

// Native <select> elements always submit a string, so an unselected/"None"
// option submits "" rather than omitting the field — z.enum(...).optional()
// only accepts undefined, not "", so this coerces "" to undefined first.
const foodAmountField = z.preprocess(emptyToUndefined, z.enum(FoodAmount).optional());
const splitShiftPositionField = z.preprocess(
  emptyToUndefined,
  z.enum(SplitShiftPosition).optional(),
);

const kennelMatesEntryCatDetailSchema = z.object({
  catId: z.coerce.number("Cat is required").int().positive("Cat is required"),
  wetFoodAmount: foodAmountField,
  foodNotes: z.string().trim().optional().transform(emptyToUndefined),
});

const individualCatEntrySchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  entryType: z.literal(CatEntryType.Individual),
  catId: z.coerce.number("Cat is required").int().positive("Cat is required"),
  fecalScores: fecalScoresField,
  fecalEmpty: fecalEmptyField,
  pee: peeField,
  peePoopNotes: z.string().trim().optional().transform(emptyToUndefined),
  dryFoodAmount: foodAmountField,
  wetFoodAmount: foodAmountField,
  foodNotes: z.string().trim().optional().transform(emptyToUndefined),
});

function buildKennelMatesCatEntrySchema(strict: boolean) {
  return z.object({
    id: z.coerce.number().int().positive().optional(),
    entryType: z.literal(CatEntryType.KennelMates),
    kennelMatesId: z.coerce
      .number("Kennel mates are required")
      .int()
      .positive("Kennel mates are required"),
    fecalScores: fecalScoresField,
    fecalEmpty: fecalEmptyField,
    pee: peeField,
    peePoopNotes: z.string().trim().optional().transform(emptyToUndefined),
    dryFoodAmount: foodAmountField,
    foodNotes: z.string().trim().optional().transform(emptyToUndefined),
    catDetails: z
      .array(kennelMatesEntryCatDetailSchema)
      .min(strict ? 1 : 0, "Add at least one cat"),
  });
}

type EntryContent = {
  fecalScores?: readonly unknown[];
  fecalEmpty?: boolean;
  pee?: boolean | null;
  peePoopNotes?: string | null;
  dryFoodAmount?: string | null;
  wetFoodAmount?: string | null;
  foodNotes?: string | null;
  catDetails?: readonly {
    wetFoodAmount?: string | null;
    foodNotes?: string | null;
  }[];
};

const filled = (value: string | null | undefined) => !!value && value.trim() !== "";

/**
 * True when nothing has been recorded on a cat entry yet. New reports start
 * with a card for every kennelled cat, so a volunteer has to fill each one in
 * or remove it before submitting — an untouched card would otherwise look
 * like "checked, nothing to report".
 */
export function isCatEntryUntouched(entry: EntryContent): boolean {
  const recorded =
    (entry.fecalScores?.length ?? 0) > 0 ||
    entry.fecalEmpty === true ||
    entry.pee === true ||
    entry.pee === false ||
    filled(entry.peePoopNotes) ||
    filled(entry.dryFoodAmount) ||
    filled(entry.wetFoodAmount) ||
    filled(entry.foodNotes) ||
    (entry.catDetails ?? []).some((d) => filled(d.wetFoodAmount) || filled(d.foodNotes));
  return !recorded;
}

export const UNTOUCHED_ENTRY_MESSAGE = "Fill in this cat's info or remove the card";

// z.discriminatedUnion requires plain ZodObject members, so the "distinct cats
// within a group entry" check is applied to the union as a whole afterward,
// not on groupCatEntrySchema directly.
function buildCatEntrySchema(strict: boolean) {
  return z
    .discriminatedUnion("entryType", [
      individualCatEntrySchema,
      buildKennelMatesCatEntrySchema(strict),
    ])
    .refine(
      (entry) =>
        entry.entryType !== CatEntryType.KennelMates ||
        new Set(entry.catDetails.map((c) => c.catId)).size === entry.catDetails.length,
      { error: "Cats must be distinct within a kennel mates entry", path: ["catDetails"] },
    )
    .refine((entry) => !entry.fecalEmpty || entry.fecalScores.length === 0, {
      error: "None can't be combined with fecal scores",
      path: ["fecalScores"],
    })
    .refine((entry) => !strict || !isCatEntryUntouched(entry), {
      error: UNTOUCHED_ENTRY_MESSAGE,
    });
}

function buildMeetAndGreetSchema(strict: boolean) {
  return z.object({
    id: z.coerce.number().int().positive().optional(),
    note: z.string().trim().optional().transform(emptyToUndefined),
    catIds: distinctCatIds("Cats must be distinct").min(strict ? 1 : 0, "Tag at least one cat"),
  });
}

// reportedState excludes Planned on purpose — that value stays admin-only,
// set from the Kennel edit form, not something a volunteer reports during a
// shift. No note field: a reported state that conflicts with the kennel's
// current state is just logged as-is — anything worth explaining goes in the
// report's Other Notes instead.
const kennelStatusSchema = z.object({
  kennelId: z.coerce.number("Kennel is required").int().positive("Kennel is required"),
  reportedState: z.enum(ReportableKennelState),
});

// Same shape as meetAndGreetSchema — kept separate since they're different
// domain concepts (cats that played together + a note, vs. a meet-and-greet).
function buildPlayGroupSchema(strict: boolean) {
  return z.object({
    id: z.coerce.number().int().positive().optional(),
    note: z.string().trim().optional().transform(emptyToUndefined),
    catIds: distinctCatIds("Cats must be distinct").min(strict ? 1 : 0, "Tag at least one cat"),
  });
}

// No default shift type: the volunteer must pick one. A draft can be saved
// before they have (the form starts blank), but submitting requires it.
function buildShiftTypeField(strict: boolean) {
  const shiftType = z.enum(ShiftType, { error: "Select a shift type" });
  return z.preprocess(emptyToUndefined, strict ? shiftType : shiftType.optional());
}

// One note about one cat (at most one per cat per report). A draft can hold
// a half-written one; submitting needs the text.
function buildMedicalNoteSchema(strict: boolean) {
  const note = z.string().trim();
  return z.object({
    id: z.coerce.number().int().positive().optional(),
    catId: z.coerce.number("Pick a cat").int().positive("Pick a cat"),
    note: strict ? note.min(1, "Write the note") : note.default(""),
    urgent: z.boolean().default(false),
    /** The urgent medical concern already raised for this note (MedicalNotesList). */
    concernNotificationId: z.coerce.number().int().positive().optional(),
  });
}

function buildShiftReportFields(strict: boolean) {
  return {
    shiftType: buildShiftTypeField(strict),
    date: z.coerce.date("Invalid date"),
    isSplitShift: z.boolean().default(false),
    splitShiftPosition: splitShiftPositionField,
    cleaningNotes: z.string().trim().optional().transform(emptyToUndefined),
    suppliesNotes: z.string().trim().optional().transform(emptyToUndefined),
    otherNotes: z.string().trim().optional().transform(emptyToUndefined),
    catEntries: z.array(buildCatEntrySchema(strict)).default([]),
    meetAndGreets: z.array(buildMeetAndGreetSchema(strict)).default([]),
    playGroups: z.array(buildPlayGroupSchema(strict)).default([]),
    medicalNotes: z
      .array(buildMedicalNoteSchema(strict))
      .refine(
        (notes) => new Set(notes.map((n) => n.catId)).size === notes.length,
        "Only one medical note per cat",
      )
      .default([]),
    kennelsStatus: z
      .array(kennelStatusSchema)
      .refine(
        (items) => new Set(items.map((i) => i.kennelId)).size === items.length,
        "Kennels must be distinct",
      )
      .default([]),
  };
}

export type KennelMatesEntryCatDetailInput = z.infer<typeof kennelMatesEntryCatDetailSchema>;
export type IndividualCatEntryInput = z.infer<typeof individualCatEntrySchema>;
export type KennelMatesCatEntryInput = z.infer<ReturnType<typeof buildKennelMatesCatEntrySchema>>;
export type CatEntryInput = z.infer<ReturnType<typeof buildCatEntrySchema>>;
export type MeetAndGreetInput = z.infer<ReturnType<typeof buildMeetAndGreetSchema>>;
export type PlayGroupInput = z.infer<ReturnType<typeof buildPlayGroupSchema>>;
export type MedicalNoteInput = z.infer<ReturnType<typeof buildMedicalNoteSchema>>;
export type KennelStatusInput = z.infer<typeof kennelStatusSchema>;

const blank = (value: string | null | undefined) => !filled(value);

/**
 * Submitting needs every cat card answered: fecal score (or None), Pee or No
 * pee, dry food, and wet food — per kennel mate on a group card, and not on a
 * Mid-day report, which records no wet food. Notes stay optional. A card with
 * nothing recorded already carries UNTOUCHED_ENTRY_MESSAGE, so it isn't
 * flagged field by field too. Lives on the report (not the entry schema)
 * because the wet food rule depends on the shift type.
 */
function requireCatEntryAnswers(
  data: { shiftType?: string; catEntries: readonly CatEntryInput[] },
  ctx: z.RefinementCtx,
) {
  const needsWetFood = data.shiftType !== ShiftType.MidDay;
  data.catEntries.forEach((entry, i) => {
    if (isCatEntryUntouched(entry)) return;
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", message, path: ["catEntries", i, ...path] });
    if (entry.fecalScores.length === 0 && !entry.fecalEmpty) {
      issue(["fecalScores"], "Pick a fecal score or None");
    }
    if (entry.pee === null) issue(["pee"], "Pick Pee or No pee");
    if (blank(entry.dryFoodAmount)) issue(["dryFoodAmount"], "Pick a dry food amount");
    if (!needsWetFood) return;
    if (entry.entryType === CatEntryType.Individual) {
      if (blank(entry.wetFoodAmount)) issue(["wetFoodAmount"], "Pick a wet food amount");
    } else {
      entry.catDetails.forEach((detail, j) => {
        if (blank(detail.wetFoodAmount)) {
          issue(["catDetails", j, "wetFoodAmount"], "Pick a wet food amount");
        }
      });
    }
  });
}

export const createShiftReportSchema = z
  .object(buildShiftReportFields(true))
  .superRefine(requireCatEntryAnswers)
  .refine((data) => !data.isSplitShift || data.shiftType !== ShiftType.MidDay, {
    error: "Split shift only applies to Morning or Evening",
    path: ["isSplitShift"],
  })
  .refine((data) => !data.isSplitShift || data.splitShiftPosition !== undefined, {
    error: "Select First or Second shift",
    path: ["splitShiftPosition"],
  });
export type CreateShiftReportInput = z.infer<typeof createShiftReportSchema>;

export const updateShiftReportSchema = createShiftReportSchema;
export type UpdateShiftReportInput = z.infer<typeof updateShiftReportSchema>;

// Lenient content schema for an in-progress report: drops the completeness
// checks above (empty group entries/meet-and-greets/play groups are fine to
// save mid-shift) and the split-shift refines (so saving a draft before
// finishing the Shift Type section doesn't bounce), but keeps every
// correctness check (distinct cats/kennels) unconditional — a draft can be
// incomplete, but never internally inconsistent.
export const draftShiftReportSchema = z.object(buildShiftReportFields(false));
export type DraftShiftReportInput = z.infer<typeof draftShiftReportSchema>;
