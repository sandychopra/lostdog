import { z } from "zod";
import { CatSex } from "../constants/catSex.ts";
import { DewormerStatus } from "../constants/dewormerStatus.ts";
import { CAT_COLOR_PATTERNS } from "../constants/catColorPattern.ts";
import { COLLAR_COLORS } from "../constants/collarColor.ts";
import { normalizeColorName } from "../constants/colorNames.ts";
import { emptyToUndefined } from "./helpers.ts";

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
  sex: z.enum(CatSex, { error: "Select a sex" }),
  // Snapped to the picklist's spelling when it matches one ignoring case and
  // spacing, so "black&White" is stored as "Black & white".
  colorPattern: z
    .string()
    .trim()
    .min(1, "Color/pattern is required")
    .transform((value) => normalizeColorName(value, CAT_COLOR_PATTERNS)),
  collarColor: z
    .string()
    .trim()
    .optional()
    .transform((value) => emptyToUndefined(value && normalizeColorName(value, COLLAR_COLORS))),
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

// Kennel is optional only at creation — a cat can be created "kennel TBD" (e.g.
// a second cat arriving alongside one that already took the shared kennel,
// pending a Group to reunite them). Editing an ungrouped cat still requires one.
const optionalKennelIdField = {
  kennelId: z.preprocess(
    emptyToUndefined,
    z.coerce.number("Must be a whole number").int().positive().optional(),
  ),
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
  .object({ ...catFieldsBase, ...optionalKennelIdField, ...shareKennelFields })
  .refine(requireDewormerDueDate, dewormerDueDateRequired);
export type CreateCatInput = z.infer<typeof createCatSchema>;

export const updateCatSchema = z
  .object(catFields)
  .refine(requireDewormerDueDate, dewormerDueDateRequired);
export type UpdateCatInput = z.infer<typeof updateCatSchema>;

// For a cat that's part of a Group: its kennel comes from the Group, not the
// Cat, so kennelId doesn't apply here.
export const updateGroupedCatSchema = z
  .object(catFieldsBase)
  .refine(requireDewormerDueDate, dewormerDueDateRequired);
export type UpdateGroupedCatInput = z.infer<typeof updateGroupedCatSchema>;
