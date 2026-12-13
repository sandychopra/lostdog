import { z } from "zod";
import { TIME_ZONES } from "../constants/timeZones.ts";

const name = (what: string) =>
  z.string().trim().min(2, `${what} must be at least 2 characters`).max(100);

/** Lowercase words joined by hyphens, as used in URLs and scripts. */
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens")
  .max(60);

export const timeZoneSchema = z.enum(
  TIME_ZONES.map((zone) => zone.value) as [string, ...string[]],
  {
    error: "Pick a time zone",
  },
);

/** Who gets a location's notification and shift-report emails; repeats are dropped. */
export const notificationEmailsSchema = z
  .array(z.email("Each recipient must be an email address").trim().toLowerCase())
  .max(20, "At most 20 recipients")
  .transform((list) => [...new Set(list)]);

/** "RCC": the rescue cats go back to when they leave without being adopted. Blank clears it. */
const partnerRescueNameSchema = z
  .string()
  .trim()
  .max(60, "At most 60 characters")
  .optional()
  .transform((value) => value || null);

export const createOrganizationSchema = z.object({
  name: name("Name"),
  slug: slugSchema.optional(),
  partnerRescueName: partnerRescueNameSchema,
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z.object({
  name: name("Name"),
  partnerRescueName: partnerRescueNameSchema,
  archived: z.boolean().optional(),
});
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const createLocationSchema = z.object({
  name: name("Name"),
  slug: slugSchema.optional(),
  timeZone: timeZoneSchema.default("America/New_York"),
  notificationEmails: notificationEmailsSchema.default([]),
  /** Kennels 1–N to create, empty and ready (0 for none). */
  kennelCount: z.coerce.number().int().min(0).max(200).default(0),
});
export type CreateLocationInput = z.infer<typeof createLocationSchema>;

export const updateLocationSchema = z.object({
  name: name("Name"),
  timeZone: timeZoneSchema,
  notificationEmails: notificationEmailsSchema,
  archived: z.boolean().optional(),
});
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

/** A location Admin's own delivery settings (recipients and time zone). */
export const locationEmailDeliverySchema = updateLocationSchema.pick({
  notificationEmails: true,
  timeZone: true,
});
export type LocationEmailDeliveryInput = z.infer<typeof locationEmailDeliverySchema>;

/** Adds an organization admin, or a location's first admin, by email (invited when new). */
export const addAdminSchema = z.object({
  email: z.email("Invalid email address").trim().toLowerCase(),
  name: z.string().trim().min(3, "Name must be at least 3 characters").optional(),
});
export type AddAdminInput = z.infer<typeof addAdminSchema>;
