import { z } from "zod";
import { CatSex } from "../constants/catSex.ts";
import { DewormerStatus } from "../constants/dewormerStatus.ts";
import { CAT_COLOR_PATTERNS } from "../constants/catColorPattern.ts";
import { COLLAR_COLORS } from "../constants/collarColor.ts";
import { normalizeColorName } from "../constants/colorNames.ts";
import { emptyToNull, emptyToUndefined } from "./helpers.ts";

const catFieldsBase = {
  name: z.string().trim().min(1, "Name is required"),
  ageYears: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number("Years must be a number")
      .int("Years must be a whole number")
      .nonnegative("Years must be zero or more")
      .optional(),
  ),
  ageMonths: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number("Months must be a number")
      .int("Months must be a whole number")
      .min(0, "Months must be 0–11")
      .max(11, "Months must be 0–11")
      .optional(),
  ),
  // Sex, color/pattern and collar are optional. A blank one becomes null (not
  // undefined) so clearing it on edit actually clears the stored value.
  sex: z.preprocess(emptyToNull, z.enum(CatSex, { error: "Select a sex" }).nullish()),
  // Snapped to the picklist's spelling when it matches one ignoring case and
  // spacing, so "black&White" is stored as "Black & white".
  colorPattern: z
    .string()
    .trim()
    .nullish()
    .transform((value) => (value ? normalizeColorName(value, CAT_COLOR_PATTERNS) : null)),
  collarColor: z
    .string()
    .trim()
    .nullish()
    .transform((value) => (value ? normalizeColorName(value, COLLAR_COLORS) : null)),
  microchipNumber: z.string().trim().optional().transform(emptyToUndefined),
  dewormerStatus: z.enum(DewormerStatus),
  dewormerDueDate: z.preprocess(emptyToUndefined, z.coerce.date("Invalid date").optional()),
  needsProbiotic: z.boolean(),
  pickupAt: z.preprocess(emptyToUndefined, z.coerce.date("Invalid date").optional()),
};

const kennelIdField = {
  kennelId: z.coerce
    .number("Kennel is required")
    .int("Must be a whole number")
    .positive("Kennel is required"),
};

// Sent with a kennel that already has a cat or kennel mates in it, after the
// Admin confirmed: the cat joins them as a kennel mate instead of a 409.
// `bonded` marks the result a bonded pair, only meaningful when it's 2 cats.
const shareKennelFields = {
  shareKennel: z.boolean().optional(),
  bonded: z.boolean().optional(),
};

const catFields = { ...catFieldsBase, ...kennelIdField, ...shareKennelFields };

// A Due dewormer only means something with a date: the DewormerDue notification
// appears on that date, so without one there would be nothing to schedule.
function requireDewormerDueDate(data: {
  dewormerStatus: DewormerStatus;
  dewormerDueDate?: Date | undefined;
}) {
  return data.dewormerStatus !== DewormerStatus.Due || data.dewormerDueDate !== undefined;
}
const dewormerDueDateRequired = {
  error: "Due date is required when the dewormer is due",
  path: ["dewormerDueDate"],
};

export const createCatSchema = z
  .object(catFields)
  .refine(requireDewormerDueDate, dewormerDueDateRequired);
export type CreateCatInput = z.infer<typeof createCatSchema>;

// Editing a cat leaves its dewormer and probiotic alone: after intake an Admin
// sets those from the cat's ⋮ menu (setDewormerDueSchema, setProbioticSchema).
// Zod strips them if an older app version still sends them.
const {
  dewormerStatus: _dewormerStatus,
  dewormerDueDate: _dewormerDueDate,
  needsProbiotic: _needsProbiotic,
  ...catEditFieldsBase
} = catFieldsBase;

export const updateCatSchema = z.object({
  ...catEditFieldsBase,
  ...kennelIdField,
  ...shareKennelFields,
});
export type UpdateCatInput = z.infer<typeof updateCatSchema>;

// For a cat that's part of KennelMates: its kennel comes from the KennelMates row, not the
// Cat, so kennelId doesn't apply here.
export const updateGroupedCatSchema = z.object(catEditFieldsBase);
export type UpdateGroupedCatInput = z.infer<typeof updateGroupedCatSchema>;

// An Admin's "Dewormer due…" from the cat's ⋮ menu: the reminder appears on
// Notifications on this date.
export const setDewormerDueSchema = z.object({
  dueDate: z.preprocess(emptyToUndefined, z.coerce.date({ error: "Choose a due date" })),
});
export type SetDewormerDueInput = z.infer<typeof setDewormerDueSchema>;

// An Admin's "Start probiotic" / "Stop probiotic".
export const setProbioticSchema = z.object({ needsProbiotic: z.boolean() });
export type SetProbioticInput = z.infer<typeof setProbioticSchema>;

// Bringing a cat that left (returned to RCC or picked up) back to PetSmart:
// a kennel to put it in (sharing as with Add Cat) and its dewormer/probiotic
// status afresh, since it's been away.
export const readmitCatSchema = z
  .object({
    ...kennelIdField,
    ...shareKennelFields,
    dewormerStatus: catFieldsBase.dewormerStatus,
    dewormerDueDate: catFieldsBase.dewormerDueDate,
    needsProbiotic: catFieldsBase.needsProbiotic,
  })
  .refine(requireDewormerDueDate, dewormerDueDateRequired);
export type ReadmitCatInput = z.infer<typeof readmitCatSchema>;

// An organization admin moves a cat to another of the organization's
// locations, into one of its kennels (sharing it with kennel mates when the
// Admin confirmed, like adding a cat).
export const transferCatSchema = z.object({
  toLocationId: z.coerce.number("Pick a location").int().positive("Pick a location"),
  ...kennelIdField,
  ...shareKennelFields,
  note: z.string().trim().max(500).optional().transform(emptyToUndefined),
});
export type TransferCatInput = z.infer<typeof transferCatSchema>;
