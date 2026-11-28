import { z } from "zod";
import { Role } from "../constants/role.ts";

// Stored exactly as typed (the login form doesn't trim), but surrounding spaces
// don't count toward the minimum, so an all-spaces password is still rejected.
// 128 matches Better Auth's maxPasswordLength (backend/src/lib/auth.ts).
export const passwordSchema = z
  .string()
  .refine((value) => value.trim().length >= 8, "Password must be at least 8 characters")
  .refine((value) => value.length <= 128, "Password must be at most 128 characters");

export const createUserSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters"),
  email: z.email("Invalid email address"),
  password: passwordSchema,
  role: z.enum(Role),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters"),
  email: z.email("Invalid email address"),
  password: z.union([z.literal(""), passwordSchema]),
  role: z.enum(Role),
});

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
