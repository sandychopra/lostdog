import { z } from "zod";
import { Role } from "../constants/role.ts";
import { UserCategory } from "../constants/userCategory.ts";

// Stored exactly as typed (the login form doesn't trim), but surrounding spaces
// don't count toward the minimum, so an all-spaces password is still rejected.
// 128 matches Better Auth's maxPasswordLength (backend/src/lib/auth.ts).
export const passwordSchema = z
  .string()
  .refine((value) => value.trim().length >= 8, "Password must be at least 8 characters")
  .refine((value) => value.length <= 128, "Password must be at most 128 characters");

// Admins never set passwords: new users get an emailed invite link to choose
// their own, and existing users can be sent a reset link (passwordLinks.ts).
export const createUserSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters"),
  email: z.email("Invalid email address"),
  role: z.enum(Role),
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
