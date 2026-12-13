import { z } from "zod";
import { LocationRole } from "../constants/locationRole.ts";
import { UserCategory } from "../constants/userCategory.ts";

// Stored exactly as typed (the login form doesn't trim), but surrounding spaces
// don't count toward the minimum, so an all-spaces password is still rejected.
// 128 matches Better Auth's maxPasswordLength (backend/src/lib/auth.ts).
export const passwordSchema = z
  .string()
  .refine((value) => value.trim().length >= 8, "Password must be at least 8 characters")
  .refine((value) => value.length <= 128, "Password must be at most 128 characters");

export const userIdentitySchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters"),
  email: z.email("Invalid email address"),
});

// A location Admin adds someone to their location. Admins never set
// passwords: a new user gets an emailed invite link to choose their own, an
// existing account (someone already at another location) is just added and
// told so, and anyone can be sent a reset link (passwordLinks.ts).
export const createUserSchema = userIdentitySchema.extend({
  /** Their role at this location. */
  role: z.enum(LocationRole),
  /** Any combination, or none; repeats are dropped. */
  categories: z
    .array(z.enum(UserCategory))
    .default([])
    .transform((list) => [...new Set(list)]),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = createUserSchema;

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: "Choose a password different from your current one",
    path: ["newPassword"],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const resetPasswordSchema = z
  .object({
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
