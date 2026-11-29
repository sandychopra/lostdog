import { Router, type Response } from "express";
import { hashPassword } from "better-auth/crypto";
import { createUserSchema, updateUserSchema } from "shared/schemas/users.ts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { createUserWithPassword } from "../lib/users.ts";
import { assertPasswordNotCompromised, PasswordCheckError } from "../lib/passwords.ts";

const router = Router();

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  deletedAt: true,
  lastLoginAt: true,
  lastActiveAt: true,
} as const;

/** Sends the error response and returns false if the password is in a known breach. */
async function passwordAllowed(password: string, res: Response): Promise<boolean> {
  try {
    await assertPasswordNotCompromised(password);
    return true;
  } catch (error) {
    if (!(error instanceof PasswordCheckError)) throw error;
    res.status(error.status).json({ error: error.message });
    return false;
  }
}

// Deleted (soft-deleted) users are left out unless ?includeDeleted=true.
router.get("/", requireAuth, requireAdmin, async (req, res: Response) => {
  const includeDeleted = req.query.includeDeleted === "true";
  const users = await prisma.user.findMany({
    where: includeDeleted ? {} : { deletedAt: null },
    select: userSelect,
    orderBy: { createdAt: "asc" },
  });

  res.json({ users });
});

router.post("/", requireAuth, requireAdmin, async (req, res: Response) => {
  const data = validate(createUserSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    res.status(409).json({ error: "Email already exists" });
    return;
  }

  if (!(await passwordAllowed(data.password, res))) return;

  // The admin chose this password, so it's only temporary.
  const userId = await createUserWithPassword(data, { mustChangePassword: true });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });

  res.status(201).json({ user });
});

router.put("/:id", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = req.params.id as string;

  const data = validate(updateUserSchema, req.body, res);
  if (!data) return;

  const { name, email, password, role } = data;

  const target = await prisma.user.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (target.deletedAt) {
    res.status(409).json({ error: "Restore this user before editing them" });
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.id !== id) {
    res.status(409).json({ error: "Email already exists" });
    return;
  }

  if (password && !(await passwordAllowed(password, res))) return;

  // A password an admin sets for someone else is temporary; they must replace it
  // at next sign-in. Resetting your own password here is already your choice.
  const isSelf = id === (req as AuthedRequest).session.user.id;

  await prisma.user.update({
    where: { id },
    data: {
      name,
      email,
      role,
      ...(password && !isSelf && { mustChangePassword: true }),
      updatedAt: new Date(),
    },
  });

  if (password) {
    const hashedPassword = await hashPassword(password);
    await prisma.account.updateMany({
      where: { userId: id, providerId: "credential" },
      data: { password: hashedPassword, updatedAt: new Date() },
    });
    // A reset is often because the account was compromised; end every
    // existing session so a stolen cookie stops working too.
    await prisma.session.deleteMany({ where: { userId: id } });
  }

  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });

  res.json({ user });
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = req.params.id as string;

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  if (user.id === (req as AuthedRequest).session.user.id) {
    res.status(403).json({ error: "You cannot delete your own account" });
    return;
  }

  await prisma.user.update({ where: { id }, data: { deletedAt: new Date() } });
  await prisma.session.deleteMany({ where: { userId: id } });

  res.json({ message: "User deleted" });
});

// Undoes a delete: the user can sign in again with their previous password.
router.post("/:id/restore", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = req.params.id as string;

  const existing = await prisma.user.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (!existing.deletedAt) {
    res.status(409).json({ error: "User is not deleted" });
    return;
  }

  const user = await prisma.user.update({
    where: { id },
    data: { deletedAt: null, updatedAt: new Date() },
    select: userSelect,
  });

  res.json({ user });
});

export default router;
