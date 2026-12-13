import { Router, type Request, type Response } from "express";
import { createUserSchema, updateUserSchema } from "shared/schemas/users.ts";
import { currentUser } from "../middleware/requireAuth.ts";
import {
  activeLocation,
  requireLocation,
  requireLocationAdmin,
} from "../middleware/requireLocation.ts";
import { validate } from "../lib/validate.ts";
import { prisma } from "../lib/prisma.ts";
import { mailer } from "../lib/mailer.ts";
import { createUser } from "../lib/users.ts";
import { hasPassword, sendPasswordLink } from "../lib/passwordLinks.ts";
import { renderAddedToLocationEmail } from "../lib/emailTemplates.ts";

// The Users page: the people in the active location (LocationMembership
// rows). An Admin adds, edits and removes members here; the account itself
// (name, email, password) is shared by every location the person is in, so it
// can only be edited here while this is their only location.

const router = Router();

// Every route acts in the request's location (X-Location-Id); see requireLocation.
router.use(requireLocation, requireLocationAdmin);

type Membership = {
  userId: string;
  role: string;
  categories: string[];
  createdAt: Date;
  deactivatedAt: Date | null;
};

/**
 * One row per member, shaped like a user with their role and categories at
 * this location. `deactivatedAt` is when they were removed from this location
 * (or their whole account was deactivated). `invitePending`: they haven't used
 * their invite link to set a password yet.
 */
async function toUserRows(memberships: Membership[]) {
  const userIds = memberships.map((m) => m.userId);
  const [users, accounts] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } } }),
    prisma.account.findMany({
      where: { providerId: "credential", userId: { in: userIds } },
      select: { userId: true },
    }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const withPassword = new Set(accounts.map((a) => a.userId));
  return memberships.flatMap((m) => {
    const user = userById.get(m.userId);
    if (!user) return [];
    return [
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: m.role,
        categories: m.categories,
        createdAt: m.createdAt,
        deactivatedAt: m.deactivatedAt ?? user.deactivatedAt,
        lastLoginAt: user.lastLoginAt,
        lastActiveAt: user.lastActiveAt,
        invitePending: !withPassword.has(user.id),
      },
    ];
  });
}

function membershipKey(req: Request, userId: string) {
  return { userId_locationId: { userId, locationId: activeLocation(req).id } };
}

/** The member and their account, or null when they aren't in this location. */
async function findMember(req: Request, userId: string) {
  const membership = await prisma.locationMembership.findUnique({
    where: membershipKey(req, userId),
  });
  if (!membership) return null;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? { ...membership, user } : null;
}

async function memberRow(req: Request, userId: string) {
  const membership = await prisma.locationMembership.findUnique({
    where: membershipKey(req, userId),
  });
  return membership ? ((await toUserRows([membership]))[0] ?? null) : null;
}

/**
 * Whether this location's Admin may change the account itself (name, email):
 * only while it belongs to nothing else, so an Admin here can't redirect the
 * sign-in email of someone who is also at, or runs, another location.
 */
async function ownsAccount(req: Request, userId: string): Promise<boolean> {
  const [user, organizationAdminships, memberships] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.organizationMembership.count({ where: { userId } }),
    prisma.locationMembership.findMany({ where: { userId } }),
  ]);
  if (!user || user.isSuperAdmin || organizationAdminships > 0) return false;
  return memberships.every((m) => m.locationId === activeLocation(req).id);
}

// Members who were removed from this location are left out unless ?includeInactive=true.
router.get("/", async (req, res: Response) => {
  const includeInactive = req.query.includeInactive === "true";
  const memberships = await prisma.locationMembership.findMany({
    where: { locationId: activeLocation(req).id, ...(!includeInactive && { deactivatedAt: null }) },
    orderBy: { createdAt: "asc" },
  });
  const users = await toUserRows(memberships);

  res.json({ users: includeInactive ? users : users.filter((u) => !u.deactivatedAt) });
});

// Adds someone to this location. A new email gets an account and an invite
// link; an email that already has an account (they're at another location
// too) just gains this location, and is told so.
router.post("/", async (req, res: Response) => {
  const data = validate(createUserSchema, req.body, res);
  if (!data) return;
  const location = activeLocation(req);

  const existing = await prisma.user.findUnique({
    where: { email: data.email },
    select: { id: true, name: true, email: true, deactivatedAt: true },
  });

  if (existing) {
    if (existing.deactivatedAt) {
      res.status(409).json({ error: "That account is deactivated; ask the app's support team" });
      return;
    }
    const membership = await prisma.locationMembership.findUnique({
      where: membershipKey(req, existing.id),
    });
    if (membership) {
      res.status(409).json({
        error: membership.deactivatedAt
          ? "That person was removed from this location; reactivate them instead"
          : "That person is already in this location",
      });
      return;
    }

    await prisma.locationMembership.create({
      data: {
        userId: existing.id,
        locationId: location.id,
        role: data.role,
        categories: data.categories,
      },
    });
    // Someone who never set a password still needs the invite; anyone else
    // just hears they can pick this location now.
    const emailSent = (await hasPassword(existing.id))
      ? await sendAddedToLocationEmail(existing, location.id)
      : await sendPasswordLink(existing, "invite");

    res
      .status(201)
      .json({ user: await memberRow(req, existing.id), emailSent, existingAccount: true });
    return;
  }

  // No password: the new user chooses one from the emailed invite link.
  const userId = await createUser(data);
  await prisma.locationMembership.create({
    data: { userId, locationId: location.id, role: data.role, categories: data.categories },
  });
  const emailSent = await sendPasswordLink({ id: userId, ...data }, "invite");

  res.status(201).json({ user: await memberRow(req, userId), emailSent, existingAccount: false });
});

async function sendAddedToLocationEmail(
  user: { name: string; email: string },
  locationId: number,
): Promise<boolean> {
  const location = await prisma.location.findUniqueOrThrow({ where: { id: locationId } });
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: location.organizationId },
  });
  try {
    await mailer.send(
      renderAddedToLocationEmail(
        user,
        { name: location.name, organizationName: organization.name },
        `${process.env.FRONTEND_URL ?? ""}/?location=${locationId}`,
      ),
    );
    return true;
  } catch (error) {
    console.error("Failed to send added-to-location email:", error);
    return false;
  }
}

router.put("/:id", async (req, res: Response) => {
  const id = req.params.id as string;

  const data = validate(updateUserSchema, req.body, res);
  if (!data) return;

  const member = await findMember(req, id);
  if (!member) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (member.deactivatedAt || member.user.deactivatedAt) {
    res.status(409).json({ error: "Reactivate this user before editing them" });
    return;
  }

  const identityChanged = data.name !== member.user.name || data.email !== member.user.email;
  if (identityChanged) {
    if (!(await ownsAccount(req, id))) {
      res.status(403).json({
        error:
          "This person also uses Biscuits elsewhere, so only they can change their name or email",
      });
      return;
    }
    const taken = await prisma.user.findUnique({ where: { email: data.email } });
    if (taken && taken.id !== id) {
      res.status(409).json({ error: "Email already exists" });
      return;
    }
  }

  await prisma.$transaction(async (tx) => {
    if (identityChanged) {
      await tx.user.update({ where: { id }, data: { name: data.name, email: data.email } });
    }
    await tx.locationMembership.update({
      where: membershipKey(req, id),
      data: { role: data.role, categories: data.categories },
    });
  });

  res.json({ user: await memberRow(req, id) });
});

/**
 * Emails the member a link to set their password: a fresh invite if they never
 * set one, otherwise a reset link. Admins never see or choose the password.
 */
router.post("/:id/password-link", async (req, res: Response) => {
  const id = req.params.id as string;

  const member = await findMember(req, id);
  if (!member) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (member.deactivatedAt || member.user.deactivatedAt) {
    res.status(409).json({ error: "Reactivate this user before sending them a link" });
    return;
  }

  const kind = (await hasPassword(id)) ? "reset" : "invite";
  if (!(await sendPasswordLink(member.user, kind))) {
    res.status(502).json({ error: "The email couldn't be sent. Please try again later." });
    return;
  }

  res.json({ kind });
});

// Removes the member from this location only: they keep their account,
// everything they recorded, and any other locations. Undone by reactivate.
router.post("/:id/deactivate", async (req, res: Response) => {
  const id = req.params.id as string;

  const member = await findMember(req, id);
  if (!member) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (id === currentUser(req).id) {
    res.status(403).json({ error: "You cannot deactivate your own account" });
    return;
  }
  if (member.deactivatedAt) {
    res.status(409).json({ error: "User is already deactivated" });
    return;
  }

  await prisma.locationMembership.update({
    where: membershipKey(req, id),
    data: { deactivatedAt: new Date() },
  });

  res.json({ message: "User deactivated" });
});

router.post("/:id/reactivate", async (req, res: Response) => {
  const id = req.params.id as string;

  const member = await findMember(req, id);
  if (!member) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (!member.deactivatedAt) {
    res.status(409).json({ error: "User is not deactivated" });
    return;
  }

  await prisma.locationMembership.update({
    where: membershipKey(req, id),
    data: { deactivatedAt: null },
  });

  res.json({ user: await memberRow(req, id) });
});

export default router;
