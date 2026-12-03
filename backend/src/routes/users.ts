import { Router, type Response } from "express";
import { createUserSchema, updateUserSchema } from "shared/schemas/users.ts";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { createUser } from "../lib/users.ts";
import { hasPassword, sendPasswordLink } from "../lib/passwordLinks.ts";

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

type SelectedUser = { id: string };

/** Adds `invitePending`: the user hasn't used their invite link to set a password yet. */
async function withInviteStatus<T extends SelectedUser>(
  users: T[],
): Promise<(T & { invitePending: boolean })[]> {
  const accounts = await prisma.account.findMany({
    where: { providerId: "credential", userId: { in: users.map((u) => u.id) } },
    select: { userId: true },
  });
  const withPassword = new Set(accounts.map((a) => a.userId));
  return users.map((u) => ({ ...u, invitePending: !withPassword.has(u.id) }));
}

async function findUser(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
  return user ? (await withInviteStatus([user]))[0] : null;
}

// Deleted (soft-deleted) users are left out unless ?includeDeleted=true.
router.get("/", requireAuth, requireAdmin, async (req, res: Response) => {
  const includeDeleted = req.query.includeDeleted === "true";
  const users = await prisma.user.findMany({
    where: includeDeleted ? {} : { deletedAt: null },
    select: userSelect,
    orderBy: { createdAt: "asc" },
  });

  res.json({ users: await withInviteStatus(users) });
});

router.post("/", requireAuth, requireAdmin, async (req, res: Response) => {
  const data = validate(createUserSchema, req.body, res);
  if (!data) return;

  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    res.status(409).json({ error: "Email already exists" });
    return;
  }

  // No password: the new user chooses one from the emailed invite link.
  const userId = await createUser(data);
  const emailSent = await sendPasswordLink({ id: userId, ...data }, "invite");

  res.status(201).json({ user: await findUser(userId), emailSent });
});

router.put("/:id", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = req.params.id as string;

  const data = validate(updateUserSchema, req.body, res);
  if (!data) return;

  const { name, email, role } = data;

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

  await prisma.user.update({
    where: { id },
    data: { name, email, role, updatedAt: new Date() },
  });

  res.json({ user: await findUser(id) });
});

/**
 * Emails the user a link to set their password: a fresh invite if they never
 * set one, otherwise a reset link. Admins never see or choose the password.
 */
router.post("/:id/password-link", requireAuth, requireAdmin, async (req, res: Response) => {
  const id = req.params.id as string;

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, deletedAt: true },
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (user.deletedAt) {
    res.status(409).json({ error: "Restore this user before sending them a link" });
    return;
  }

  const kind = (await hasPassword(id)) ? "reset" : "invite";
  if (!(await sendPasswordLink(user, kind))) {
    res.status(502).json({ error: "The email couldn't be sent. Please try again later." });
    return;
  }

  res.json({ kind });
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

// Undoes a delete: the user can sign in again with their previous password
// (or, if they never set one, be sent a fresh invite).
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

  await prisma.user.update({
    where: { id },
    data: { deletedAt: null, updatedAt: new Date() },
  });

  res.json({ user: await findUser(id) });
});

export default router;
