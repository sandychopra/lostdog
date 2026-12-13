import { z } from "zod";

const distinctCatIds = z
  .array(z.coerce.number().int().positive())
  .min(2, "Select at least 2 cats")
  .refine((ids) => new Set(ids).size === ids.length, "Cats must be distinct");

export const createKennelMatesSchema = z
  .object({
    catIds: distinctCatIds,
    kennelId: z.coerce.number("Kennel is required").int().positive("Kennel is required"),
    bonded: z.boolean().default(false),
  })
  .refine((data) => !data.bonded || data.catIds.length === 2, {
    error: "Bonded can only be set on kennel mates of exactly two cats",
    path: ["bonded"],
  });

export type CreateKennelMatesInput = z.infer<typeof createKennelMatesSchema>;

export const updateKennelMatesSchema = z.object({
  bonded: z.boolean(),
});

export type UpdateKennelMatesInput = z.infer<typeof updateKennelMatesSchema>;

export const addKennelMatesCatSchema = z.object({
  catId: z.coerce.number("Cat is required").int().positive("Cat is required"),
});

export type AddKennelMatesCatInput = z.infer<typeof addKennelMatesCatSchema>;
