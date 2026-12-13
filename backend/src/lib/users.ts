import { hashPassword } from "better-auth/crypto";
import { prisma } from "./prisma.ts";

/**
 * Creates a User with no password and no memberships: the Users page does
 * this (adding the membership itself) and then emails an invite link
 * (passwordLinks.ts), which creates the credential Account when they choose
 * one. Callers validate input and check for a duplicate email first. Returns the id.
 */
export async function createUser({
  name,
  email,
}: {
  name: string;
  email: string;
}): Promise<string> {
  const userId = crypto.randomUUID();
  const now = new Date();
  await prisma.user.create({
    data: {
      id: userId,
      name,
      email,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    },
  });
  return userId;
}

/**
 * Creates a User plus the Better Auth "credential" Account holding their
 * password hash — what sign-up would do, which is disabled (admins add users).
 * Callers validate input and check for a duplicate email first. Returns the id.
 * `mustChangePassword` makes the user pick their own password at next sign-in,
 * for a generated one (see requireAuth). Only the create-super-admin script uses this.
 */
export async function createUserWithPassword(
  { name, email, password }: { name: string; email: string; password: string },
  {
    mustChangePassword = false,
    isSuperAdmin = false,
  }: { mustChangePassword?: boolean; isSuperAdmin?: boolean } = {},
): Promise<string> {
  const hashedPassword = await hashPassword(password);
  const userId = crypto.randomUUID();
  const now = new Date();

  await prisma.$transaction([
    prisma.user.create({
      data: {
        id: userId,
        name,
        email,
        emailVerified: false,
        isSuperAdmin,
        mustChangePassword,
        createdAt: now,
        updatedAt: now,
      },
    }),
    prisma.account.create({
      data: {
        id: crypto.randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hashedPassword,
        createdAt: now,
        updatedAt: now,
      },
    }),
  ]);

  return userId;
}

/**
 * The account for an email, creating it (with no password) when there's none.
 * `created` says whether it's new, so the caller knows to send an invite
 * rather than a "you've been added" note. A deactivated account is returned
 * as is; callers refuse it.
 */
export async function findOrCreateUser({ name, email }: { name?: string; email: string }) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return { user: existing, created: false };
  const id = await createUser({ name: name ?? email.split("@")[0]!, email });
  return { user: await prisma.user.findUniqueOrThrow({ where: { id } }), created: true };
}
