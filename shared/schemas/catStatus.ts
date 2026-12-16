import { z } from "zod";
import { CatStatus } from "../constants/catStatus.ts";
import { emptyToUndefined } from "./helpers.ts";

// PickedUp is handed to confirmPickup (no scheduled pickup needed). Only an
// Adopted cat has a pickup time: pickupAt is ignored for every other status.
export const changeCatStatusSchema = z.object({
  status: z.enum([
    CatStatus.Available,
    CatStatus.PendingAdoption,
    CatStatus.Adopted,
    CatStatus.PickedUp,
  ]),
  pickupAt: z.preprocess(emptyToUndefined, z.coerce.date("Invalid date").optional().nullable()),
});
export type ChangeCatStatusInput = z.infer<typeof changeCatStatusSchema>;

export const returnToPartnerSchema = z.object({
  reason: z.string().trim().optional().transform(emptyToUndefined),
});
export type ReturnToPartnerInput = z.infer<typeof returnToPartnerSchema>;
